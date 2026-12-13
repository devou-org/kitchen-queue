import type { RestaurantAccessProfile } from '../security/ai-access-control.service';

export type AIModuleName =
  | 'sales'
  | 'tables'
  | 'inventory'
  | 'products'
  | 'orders'
  | 'finance'
  | 'loyalty'
  | 'knowledge'
  | 'external';

export interface AIExecutionContext {
  restaurantId: string;
  userId?: string;
  sessionId?: string;
  businessDate?: string;
  timezone?: string;
  accessProfile?: RestaurantAccessProfile;
}

export interface IAIModule {
  readonly name: AIModuleName;
  readonly description: string;

  /**
   * Returns Gemini Function Declaration schemas for this module
   */
  getFunctionDeclarations(): any[];

  /**
   * Executes a tool belonging to this module
   */
  execute(
    functionName: string,
    args: any,
    context: AIExecutionContext
  ): Promise<any>;
}
