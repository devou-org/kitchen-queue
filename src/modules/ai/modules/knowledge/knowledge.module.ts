import { IAIModule, AIModuleName, AIExecutionContext, AIToolMetadata } from '../ai-module.interface';
import { KNOWLEDGE_TOOLS_DECLARATIONS, KNOWLEDGE_TOOL_METADATA } from './knowledge.declarations';
import { searchRestaurantKnowledge } from '../../services/knowledge.service';

export class KnowledgeAIModule implements IAIModule {
  readonly name: AIModuleName = 'knowledge';
  readonly description = 'Restaurant profile configuration, operating hours, active staff count, and category setups.';

  getFunctionDeclarations(): any[] {
    return KNOWLEDGE_TOOLS_DECLARATIONS;
  }

  getToolMetadata(): Record<string, AIToolMetadata> {
    return KNOWLEDGE_TOOL_METADATA;
  }

  async execute(functionName: string, args: any, context: AIExecutionContext): Promise<any> {
    const { restaurantId } = context;

    switch (functionName) {
      case 'searchRestaurantKnowledge':
        return await searchRestaurantKnowledge(restaurantId, args);
      default:
        throw new Error(`Tool function "${functionName}" is not handled by KnowledgeAIModule.`);
    }
  }
}

