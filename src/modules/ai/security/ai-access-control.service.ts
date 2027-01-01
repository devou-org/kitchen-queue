import { NextRequest, NextResponse } from 'next/server';
import { getRestaurantById, getRestaurantBySlug, getRestaurantModules } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { hasModulePermission } from '@/lib/admin-modules';
import { getOrSetCache } from '../cache/ttl-cache';
export type AIModuleName =
  | 'sales'
  | 'products'
  | 'orders'
  | 'finance'
  | 'inventory'
  | 'tables'
  | 'knowledge'
  | 'external';
import { AIAgentError } from '../errors/ai-error-handler';

export interface RestaurantAccessProfile {
  restaurantId: string;
  selectedProduct: string;
  billingTier: string;
  billingStatus: string;
  enabledModules: Record<string, boolean>;
  userPermissions: string[];
  isAdmin: boolean;
}

const MODULE_SUBSCRIPTION_REQUIREMENT: Partial<Record<AIModuleName, string>> = {
  inventory: 'INVENTORY',
  tables: 'ONLINE_ORDERING',
  orders: 'ONLINE_ORDERING',
  products: 'DIGITAL_MENU',
  finance: 'FINANCE_MANAGEMENT',
};

const TOOL_RBAC_REQUIREMENT: Record<string, string> = {
  // Sales & Analytics
  getSalesSummary: 'analytics',
  getSalesTrend: 'analytics',
  getHourlySales: 'analytics',
  getTopProducts: 'analytics',
  getBottomProducts: 'analytics',
  getCategoryPerformance: 'analytics',
  getAverageOrderValue: 'analytics',
  getCancellationRate: 'analytics',
  comparePeriods: 'analytics',
  // Products
  listProducts: 'products',
  createProduct: 'products',
  updateProduct: 'products',
  deleteProduct: 'products',
  listCategories: 'products',
  createCategory: 'products',
  deleteCategory: 'products',
  reorderCategories: 'products',
  reorderMenuItems: 'products',
  // Orders
  listOrders: 'orders',
  getOrderStatus: 'orders',
  getOrderAndKitchenTimingAnalytics: 'orders',
  // Finance
  getFinanceSummary: 'finance',
  listFinanceTransactions: 'finance',
  getTillReconciliation: 'finance',
  createExpense: 'finance',
  deleteExpense: 'finance',
  // Inventory
  getInventorySummary: 'inventory',
  listLowStockIngredients: 'inventory',
  updateIngredientStock: 'inventory',
  listIngredients: 'inventory',
  createIngredient: 'inventory',
  deleteIngredient: 'inventory',
  listRecipes: 'inventory',
  createRecipe: 'inventory',
  deleteRecipe: 'inventory',
  listSuppliers: 'inventory',
  createSupplier: 'inventory',
  deleteSupplier: 'inventory',
  recordWastage: 'inventory',
  createPurchaseOrder: 'inventory',
  deletePurchaseOrder: 'inventory',
  // Tables
  getTableOccupancy: 'tables',
  getTableTurnover: 'tables',
  getAverageTableTurnTime: 'tables',
  getTableUtilization: 'tables',
  getTableUsageByHour: 'tables',
  getTablePerformance: 'tables',
  getTopTablesByRevenue: 'tables',
  getBottomTablesByRevenue: 'tables',
  getTableCapacityPerformance: 'tables',
  getRevenuePerTableHour: 'tables',
  getTableOperationsInsights: 'tables',
  // Knowledge, Settings & External
  getRestaurantSettings: 'settings',
  updateRestaurantSettings: 'settings',
  searchRestaurantKnowledge: 'settings',
  getHolidays: 'analytics',
  getWeather: 'analytics',
  // Loyalty
  getLoyaltyOverview: 'loyalty',
  listLoyaltyCustomers: 'loyalty',
  listLoyaltyRewards: 'loyalty',
  listLoyaltyTransactions: 'loyalty',
  adjustLoyaltyPoints: 'loyalty',
  createLoyaltyReward: 'loyalty',
  deleteLoyaltyReward: 'loyalty',
  updateLoyaltySettings: 'loyalty',
};

const TOOL_SUBSCRIPTION_MODULE: Record<string, string> = {
  getInventorySummary: 'INVENTORY',
  listLowStockIngredients: 'INVENTORY',
  updateIngredientStock: 'INVENTORY',
  listIngredients: 'INVENTORY',
  createIngredient: 'INVENTORY',
  deleteIngredient: 'INVENTORY',
  listRecipes: 'INVENTORY',
  createRecipe: 'INVENTORY',
  deleteRecipe: 'INVENTORY',
  listSuppliers: 'INVENTORY',
  createSupplier: 'INVENTORY',
  deleteSupplier: 'INVENTORY',
  recordWastage: 'INVENTORY',
  createPurchaseOrder: 'INVENTORY',
  deletePurchaseOrder: 'INVENTORY',
  getFinanceSummary: 'FINANCE_MANAGEMENT',
  listFinanceTransactions: 'FINANCE_MANAGEMENT',
  getTillReconciliation: 'FINANCE_MANAGEMENT',
  createExpense: 'FINANCE_MANAGEMENT',
  deleteExpense: 'FINANCE_MANAGEMENT',
  listOrders: 'ONLINE_ORDERING',
  getOrderStatus: 'ONLINE_ORDERING',
  getOrderAndKitchenTimingAnalytics: 'ONLINE_ORDERING',
  getTableOccupancy: 'ONLINE_ORDERING',
  getTableTurnover: 'ONLINE_ORDERING',
  getAverageTableTurnTime: 'ONLINE_ORDERING',
  getTableUtilization: 'ONLINE_ORDERING',
  getTableUsageByHour: 'ONLINE_ORDERING',
  getTablePerformance: 'ONLINE_ORDERING',
  getTopTablesByRevenue: 'ONLINE_ORDERING',
  getBottomTablesByRevenue: 'ONLINE_ORDERING',
  getTableCapacityPerformance: 'ONLINE_ORDERING',
  getRevenuePerTableHour: 'ONLINE_ORDERING',
  getTableOperationsInsights: 'ONLINE_ORDERING',
};

export class AIAccessControlService {
  static async resolveRequestAuth(request: NextRequest): Promise<{
    errorResponse?: NextResponse;
    restaurantId?: string;
    restaurant?: Record<string, unknown>;
    userId?: string;
    isAdmin?: boolean;
    permissions?: string[];
  }> {
    const slug = request.headers.get('x-restaurant-slug');
    if (!slug) {
      return {
        errorResponse: NextResponse.json(
          { success: false, error: 'Restaurant slug is required in x-restaurant-slug header' },
          { status: 400 }
        ),
      };
    }

    const restaurant = await getRestaurantBySlug(slug);
    if (!restaurant) {
      return {
        errorResponse: NextResponse.json({ success: false, error: 'Restaurant not found' }, { status: 404 }),
      };
    }

    const admin = await requireAdmin(request);
    if (!admin || (!admin.isAdmin && !admin.isStaff)) {
      return {
        errorResponse: NextResponse.json(
          { success: false, error: 'Unauthorized: Authentication required' },
          { status: 401 }
        ),
      };
    }

    if (admin.restaurantId && admin.restaurantId !== restaurant.id && !admin.isSuperAdmin) {
      return {
        errorResponse: NextResponse.json(
          { success: false, error: 'Forbidden: Cross-tenant access is prohibited' },
          { status: 403 }
        ),
      };
    }

    const resolvedPermissions = admin.permissions || (admin.isAdmin ? ['*'] : []);
    if (!hasModulePermission(resolvedPermissions, 'ai', Boolean(admin.isAdmin))) {
      return {
        errorResponse: NextResponse.json(
          { success: false, error: 'Forbidden: AI Analyst permission is required' },
          { status: 403 }
        ),
      };
    }

    return {
      restaurantId: restaurant.id,
      restaurant: restaurant as Record<string, unknown>,
      userId: admin.userId,
      isAdmin: Boolean(admin.isAdmin),
      permissions: resolvedPermissions,
    };
  }

  static async getAccessProfile(params: {
    restaurantId: string;
    isAdmin: boolean;
    permissions?: string[];
    restaurant?: Record<string, unknown>;
  }): Promise<RestaurantAccessProfile> {
    const [restaurant, enabledModules] = await Promise.all([
      params.restaurant
        ? Promise.resolve(params.restaurant)
        : getOrSetCache(`ai:rest:${params.restaurantId}`, 60_000, () =>
            getRestaurantById(params.restaurantId)
          ),
      getOrSetCache(`ai:modules:${params.restaurantId}`, 60_000, async () => {
        const moduleRows = await getRestaurantModules(params.restaurantId);
        const map: Record<string, boolean> = {};
        for (const row of moduleRows || []) {
          map[row.module_name] = Boolean(row.is_enabled);
        }
        return map;
      }),
    ]);

    if (!restaurant) {
      throw new Error('Restaurant not found.');
    }

    return {
      restaurantId: params.restaurantId,
      selectedProduct: (restaurant.selected_product as string) || 'POS',
      billingTier: (restaurant.billing_tier as string) || 'ESSENTIAL',
      billingStatus: (restaurant.billing_status as string) || 'ACTIVE',
      enabledModules,
      userPermissions: params.permissions || (params.isAdmin ? ['*'] : []),
      isAdmin: params.isAdmin,
    };
  }

  static isModuleAccessible(moduleName: AIModuleName, profile: RestaurantAccessProfile): boolean {
    const requiredSubModule = MODULE_SUBSCRIPTION_REQUIREMENT[moduleName];
    if (requiredSubModule && profile.enabledModules[requiredSubModule] === false) {
      return false;
    }
    return true;
  }

  static filterAuthorizedModules(
    modules: AIModuleName[],
    profile: RestaurantAccessProfile
  ): { allowed: AIModuleName[]; locked: AIModuleName[] } {
    const allowed: AIModuleName[] = [];
    const locked: AIModuleName[] = [];

    for (const mod of modules) {
      if (this.isModuleAccessible(mod, profile)) {
        allowed.push(mod);
      } else {
        locked.push(mod);
      }
    }
    return { allowed, locked };
  }

  static isToolAuthorized(toolName: string, profile: RestaurantAccessProfile): boolean {
    const requiredSubModule = TOOL_SUBSCRIPTION_MODULE[toolName];
    if (requiredSubModule && profile.enabledModules[requiredSubModule] === false) {
      return false;
    }

    const requiredPerm = TOOL_RBAC_REQUIREMENT[toolName];
    if (requiredPerm && !hasModulePermission(profile.userPermissions, requiredPerm, profile.isAdmin)) {
      return false;
    }

    return true;
  }

  static assertToolAuthorized(toolName: string, profile: RestaurantAccessProfile): void {
    const requiredSubModule = TOOL_SUBSCRIPTION_MODULE[toolName];
    if (requiredSubModule && profile.enabledModules[requiredSubModule] === false) {
      throw new AIAgentError(
        'SUBSCRIPTION_LOCKED',
        `This operation requires the ${requiredSubModule.replace(/_/g, ' ')} module, which is not enabled in your restaurant's current subscription plan (${profile.billingTier}).`,
        `Module ${requiredSubModule} disabled for restaurant ${profile.restaurantId}`,
        403
      );
    }

    const requiredPerm = TOOL_RBAC_REQUIREMENT[toolName];
    if (requiredPerm && !hasModulePermission(profile.userPermissions, requiredPerm, profile.isAdmin)) {
      throw new AIAgentError(
        'FORBIDDEN',
        `You do not have the "${requiredPerm}" permission required to run ${toolName}.`,
        `Missing permission ${requiredPerm} for tool ${toolName}`,
        403
      );
    }
  }
}

