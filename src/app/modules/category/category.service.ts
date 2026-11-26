import { StatusCodes } from 'http-status-codes';
import QueryBuilder from '../../builder/QueryBuilder';
import ApiError from '../../../errors/ApiError';
import { Category } from './category.model';
import { ICategory } from './category.interface';
import {
  activeNameFilter,
  clearCategoryCache,
  getCachedCategories,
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
const getCategoryByIdService = async (id: string): Promise<ICategory> => {
  const result = await Category.findOne({ _id: id, isDeleted: false });

  if (!result) {
    throw new ApiError(StatusCodes.NOT_FOUND, 'Category not found');
  }

  return result;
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

  const [data, pagination] = await Promise.all([
    categoryQuery.modelQuery.lean(),
    categoryQuery.getPaginationInfo(),
  ]);

  const response: ICategoryListResponse = {
    data: data as unknown as ICategory[],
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
