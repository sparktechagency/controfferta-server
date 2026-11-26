import { StatusCodes } from 'http-status-codes';
import { JwtPayload } from 'jsonwebtoken';
import { FilterQuery, Types } from 'mongoose';
import QueryBuilder from '../../builder/QueryBuilder';
import ApiError from '../../../errors/ApiError';
import { clearCategoryCache } from '../category/category.helper';
import { Category } from '../category/category.model';
import { UserRole } from '../user/user.constant';
import { LeadStatus, leadStatusTransitions } from './lead.constant';
import {
  IBulkCreateLeadsPayload,
  IBulkCreateLeadsResponse,
  ILead,
} from './lead.interface';
import { Lead } from './lead.model';
import {
  notifyNewMatchingLead,
  notifyLeadStatusChanged,
} from '../../../helpers/notificationHelper';

const categoryFields = 'name creditCost iconUrl';

const isStaff = (role: string) =>
  role === UserRole.Admin || role === UserRole.SuperAdmin;

// contact stays hidden until a provider unlocks the lead
const hideContact = (lead: object) => {
  const rest = { ...(lead as Record<string, unknown>) };
  delete rest.client;
  return rest;
};

const createdAtRange = (query: Record<string, unknown>) => {
  const range: { $gte?: Date; $lte?: Date } = {};
  if (typeof query.from === 'string') range.$gte = new Date(query.from);
  if (typeof query.to === 'string') range.$lte = new Date(query.to);
  return Object.keys(range).length ? range : undefined;
};

// ---------------- create lead ----------------
const createLeadService = async (
  payload: Omit<
    ILead,
    '_id' | 'uid' | 'status' | 'isDeleted' | 'createdAt' | 'updatedAt'
  >,
) => {
  // check if the category is active
  const category = await Category.exists({
    _id: payload.category,
    isDeleted: false,
  });
  if (!category) {
    throw new ApiError(StatusCodes.NOT_FOUND, 'Category not found');
  }

  const result = await Lead.create(payload);
  if (result.status === LeadStatus.Accepted) {
    await notifyNewMatchingLead({
      leadId: result._id.toString(),
      categoryId: result.category.toString(),
      title: result.title,
    });
    await clearCategoryCache();
  }
  return result.populate('category', categoryFields);
};

// ---------------- update lead status ----------------
const updateLeadStatusService = async (id: string, status: LeadStatus) => {
  const lead = await Lead.findOne({ _id: id, isDeleted: false });
  if (!lead) {
    throw new ApiError(StatusCodes.NOT_FOUND, 'Lead not found');
  }

  // only allow the next status in the review flow
  const allowed = leadStatusTransitions[lead.status];
  if (!allowed.includes(status)) {
    throw new ApiError(
      StatusCodes.BAD_REQUEST,
      'This status change is not allowed',
    );
  }

  const oldStatus = lead.status;
  lead.status = status;
  await lead.save();

  if (oldStatus === LeadStatus.Accepted || status === LeadStatus.Accepted) {
    await clearCategoryCache();
  }

  if (status === LeadStatus.Accepted) {
    await notifyNewMatchingLead({
      leadId: lead._id.toString(),
      categoryId: (lead.category._id ?? lead.category).toString(),
      title: lead.title,
    });
  } else {
    await notifyLeadStatusChanged({
      leadId: lead._id.toString(),
      title: lead.title,
      status,
    });
  }

  return lead.populate('category', categoryFields);
};

// ---------------- delete lead ----------------
const deleteLeadService = async (id: string) => {
  // soft delete, and leave any future unlock rows in place
  const result = await Lead.findOneAndUpdate(
    { _id: id, isDeleted: false },
    { isDeleted: true },
    { new: true },
  );

  if (!result) {
    throw new ApiError(StatusCodes.NOT_FOUND, 'Lead not found');
  }

  if (result.status === LeadStatus.Accepted) {
    await clearCategoryCache();
  }

  return result;
};

// ---------------- get lead by id ----------------
const getLeadByIdService = async (id: string, user: JwtPayload) => {
  const staff = isStaff(user.role);
  const lead = await Lead.findOne({
    _id: id,
    isDeleted: false,
    // providers only see accepted leads
    ...(staff ? {} : { status: LeadStatus.Accepted }),
  })
    .populate('category', categoryFields)
    .lean();

  if (!lead) {
    throw new ApiError(StatusCodes.NOT_FOUND, 'Lead not found');
  }

  // hide contact until the lead is unlocked
  if (!staff) return hideContact(lead);
  return lead;
};

// ---------------- get lead feed ----------------
const getLeadFeedService = async (query: Record<string, unknown>) => {
  const filter: FilterQuery<ILead> = {
    isDeleted: false,
    status: LeadStatus.Accepted,
  };
  const createdAt = createdAtRange(query);
  if (createdAt) filter.createdAt = createdAt;

  // accepted leads only, searched by the project address
  const leadQuery = new QueryBuilder(Lead.find(filter), query)
    .search(['address'])
    .filter(['isDeleted', 'status', 'from', 'to'])
    .sort()
    .paginate()
    .fields();

  const [rows, pagination] = await Promise.all([
    leadQuery.modelQuery.populate('category', categoryFields).lean(),
    leadQuery.getPaginationInfo(),
  ]);

  return {
    data: rows.map(lead => hideContact(lead)),
    pagination,
  };
};

// ---------------- get all leads ----------------
const getAllLeadsService = async (query: Record<string, unknown>) => {
  const leadQuery = new QueryBuilder(Lead.find({ isDeleted: false }), query)
    .search(['title', 'address', 'client.name', 'client.email'])
    .filter(['isDeleted'])
    .sort()
    .paginate()
    .fields();

  const [data, pagination] = await Promise.all([
    leadQuery.modelQuery.populate('category', categoryFields).lean(),
    leadQuery.getPaginationInfo(),
  ]);

  return { data, pagination };
};

// ---------------- bulk create leads (import) ----------------
const bulkCreateLeadsService = async (
  payload: IBulkCreateLeadsPayload,
): Promise<IBulkCreateLeadsResponse> => {
  const skipInvalid = payload.options?.skipInvalid ?? false;
  const categories = await Category.find({ isDeleted: false }).lean();

  const idMap = new Map<string, Types.ObjectId>();
  const nameMap = new Map<string, Types.ObjectId>();

  for (const cat of categories) {
    idMap.set(cat._id.toString(), cat._id as Types.ObjectId);
    nameMap.set(cat.name.trim().toLowerCase(), cat._id as Types.ObjectId);
  }

  const validLeadPayloads: Array<{
    originalIndex: number;
    doc: Partial<ILead>;
  }> = [];
  const errors: Array<{ index: number; title?: string; reason: string }> = [];

  for (let i = 0; i < payload.leads.length; i++) {
    const item = payload.leads[i];
    const categoryInput = item.category?.trim();

    const resolvedCategoryId =
      idMap.get(categoryInput) ??
      nameMap.get(categoryInput?.toLowerCase());

    if (!resolvedCategoryId) {
      const reason = `Category '${item.category}' not found`;
      if (!skipInvalid) {
        throw new ApiError(
          StatusCodes.BAD_REQUEST,
          `Import failed at row ${i + 1}: ${reason}`,
        );
      }
      errors.push({ index: i, title: item.title, reason });
      continue;
    }

    validLeadPayloads.push({
      originalIndex: i,
      doc: {
        title: item.title,
        description: item.description,
        category: resolvedCategoryId,
        address: item.address,
        location: {
          type: 'Point',
          coordinates: item.location?.coordinates ?? [0, 0],
        },
        budgetRange: item.budgetRange,
        timeline: item.timeline,
        client: {
          name: item.client.name,
          email: item.client.email.toLowerCase(),
          phone: {
            countryCode: item.client.phone.countryCode || '+39',
            number: item.client.phone.number,
          },
          address: item.client.address || item.address,
        },
        status: LeadStatus.Accepted,
      },
    });
  }

  const createdLeads: ILead[] = [];

  for (const { originalIndex, doc } of validLeadPayloads) {
    try {
      const created = await Lead.create(doc);
      createdLeads.push(created);
    } catch (err: any) {
      if (!skipInvalid) {
        throw new ApiError(
          StatusCodes.BAD_REQUEST,
          `Failed to save lead at index ${originalIndex}: ${err.message}`,
        );
      }
      errors.push({
        index: originalIndex,
        title: doc.title,
        reason: err.message || 'Database validation error',
      });
    }
  }

  if (createdLeads.length > 0) {
    await clearCategoryCache();

    for (const lead of createdLeads) {
      await notifyNewMatchingLead({
        leadId: lead._id.toString(),
        categoryId: (lead.category._id ?? lead.category).toString(),
        title: lead.title,
      });
    }
  }

  return {
    total: payload.leads.length,
    importedCount: createdLeads.length,
    failedCount: errors.length,
    importedLeadIds: createdLeads.map(l => l._id.toString()),
    errors,
  };
};

export const LeadServices = {
  createLeadService,
  updateLeadStatusService,
  deleteLeadService,
  getLeadByIdService,
  getLeadFeedService,
  getAllLeadsService,
  bulkCreateLeadsService,
};
