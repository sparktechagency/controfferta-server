import { StatusCodes } from 'http-status-codes';
import QueryBuilder from '../../builder/QueryBuilder';
import ApiError from '../../../errors/ApiError';
import { Category } from './category.model';
import { ICategory, ICategoryWithLeadCount } from './category.interface';
import {
  activeNameFilter,
  clearCategoryCache,
  getCachedCategories,
  getCategoryLeadCount,
  getCategoryLeadCounts,
  ICategoryListResponse,
  isCacheable,
  setCachedCategories,
} from './category.helper';

// ---------------- create category ----------------
const createCategoryService = async (
  payload: Pick<ICategory, 'name' | 'description' | 'creditCost'> & {
    iconUrl?: string;
  },
): Promise<ICategory> => {
  // check if category name is already exists
  const existing = await Category.exists(activeNameFilter(payload.name));
  if (existing) {
    throw new ApiError(StatusCodes.CONFLICT, 'Category already exists');
  }

  const result = await Category.create(payload);
  await clearCategoryCache();
  return result;
};

// ---------------- update category ----------------
const updateCategoryService = async (
  id: string,
  payload: Partial<
    Pick<ICategory, 'name' | 'description' | 'iconUrl' | 'creditCost'>
  >,
): Promise<ICategory> => {
  // check if category name is already exists
  if (payload.name) {
    const existing = await Category.exists(activeNameFilter(payload.name, id));
    if (existing) {
      throw new ApiError(StatusCodes.CONFLICT, 'Category already exists');
    }
  }

  const result = await Category.findOneAndUpdate(
    { _id: id, isDeleted: false },
    payload,
    { new: true, runValidators: true },
  );

  if (!result) {
    throw new ApiError(StatusCodes.NOT_FOUND, 'Category not found');
  }

  await clearCategoryCache();
  return result;
};

// ---------------- delete category ----------------
const deleteCategoryService = async (id: string): Promise<ICategory> => {
  // soft delete so the name can be used again
  const result = await Category.findOneAndUpdate(
    { _id: id, isDeleted: false },
    { isDeleted: true },
    { new: true },
  );

  if (!result) {
    throw new ApiError(StatusCodes.NOT_FOUND, 'Category not found');
  }

  await clearCategoryCache();
  return result;
};

// ---------------- get category by id ----------------
const getCategoryByIdService = async (
  id: string,
): Promise<ICategoryWithLeadCount> => {
  const result = await Category.findOne({ _id: id, isDeleted: false }).lean();

  if (!result) {
    throw new ApiError(StatusCodes.NOT_FOUND, 'Category not found');
  }

  const totalLeads = await getCategoryLeadCount(result._id);

  return {
    ...(result as unknown as ICategory),
    totalLeads,
  };
};

// ---------------- get all categories ----------------
const getAllCategoriesService = async (
  query: Record<string, unknown>,
): Promise<ICategoryListResponse> => {
  const cacheEligible = isCacheable(query);

  if (cacheEligible) {
    const cached = await getCachedCategories();
    if (cached) return cached;
  }

  const categoryQuery = new QueryBuilder(
    Category.find({ isDeleted: false }),
    query,
  )
    .search(['name', 'description'])
    .filter(['isDeleted'])
    .sort()
    .paginate()
    .fields();

  const [categories, pagination] = await Promise.all([
    categoryQuery.modelQuery.lean(),
    categoryQuery.getPaginationInfo(),
  ]);

  const categoryIds = (categories as unknown as ICategory[]).map(
    cat => cat._id,
  );
  const countMap = await getCategoryLeadCounts(categoryIds);

  const data: ICategoryWithLeadCount[] = (
    categories as unknown as ICategory[]
  ).map(cat => ({
    ...cat,
    totalLeads: countMap.get(cat._id.toString()) ?? 0,
  }));

  const response: ICategoryListResponse = {
    data,
    pagination,
  };

  if (cacheEligible) {
    await setCachedCategories(response);
  }

  return response;
};

export const CategoryServices = {
  createCategoryService,
  updateCategoryService,
  deleteCategoryService,
  getCategoryByIdService,
  getAllCategoriesService,
};
