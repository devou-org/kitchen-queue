import type { AIToolMetadata } from '../ai-module.interface';

export const KNOWLEDGE_TOOLS_DECLARATIONS = [
  {
    name: 'searchRestaurantKnowledge',
    description: 'Returns general restaurant configuration, operating hours, active staff count, and menu categories.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Knowledge field to query' }
      }
    }
  }
];

export const KNOWLEDGE_TOOL_METADATA: Record<string, AIToolMetadata> = {
  searchRestaurantKnowledge: {
    examples: [
      'What are our restaurant opening and closing hours?',
      'Kitne staff members active hain aur store timing kya hai?',
      'Check restaurant settings and GST configuration',
      'What menu categories and timezone are configured?',
    ],
    notFor: 'Do not use for sales, orders, or today business date lookups.',
  },
};

