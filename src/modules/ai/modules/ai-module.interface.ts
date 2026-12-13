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

export interface AIToolMetadata {
  examples: string[];
  notFor?: string;
}

export interface AIToolEntry {
  name: string;
  module: AIModuleName;
  declaration: any;
  metadata: AIToolMetadata;
}

export interface IAIModule {
  readonly name: AIModuleName;
  readonly description: string;

  /**
   * Returns Gemini Function Declaration schemas for this module
   */
  getFunctionDeclarations(): any[];

  /**
   * Optional per-tool metadata (examples & negative guidance) for embedding tool selection
   */
  getToolMetadata?(): Record<string, AIToolMetadata>;

  /**
   * Executes a tool belonging to this module
   */
  execute(
    functionName: string,
    args: any,
    context: AIExecutionContext
  ): Promise<any>;
}
