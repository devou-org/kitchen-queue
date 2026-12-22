import type { AIToolMetadata } from '../ai-module.interface';

export const EXTERNAL_TOOLS_DECLARATIONS = [
  {
    name: 'getHolidays',
    description: 'Returns public, national, and state holidays within date range.',
    parameters: {
      type: 'OBJECT',
      properties: {
        startDate: { type: 'STRING', description: 'YYYY-MM-DD start' },
        endDate: { type: 'STRING', description: 'YYYY-MM-DD end' }
      },
      required: ['startDate', 'endDate']
    }
  },
  {
    name: 'getWeather',
    description: 'Returns weather metrics (temperature, rainfall, conditions) using Open-Meteo.',
    parameters: {
      type: 'OBJECT',
      properties: {
        startDate: { type: 'STRING', description: 'YYYY-MM-DD start' },
        endDate: { type: 'STRING', description: 'YYYY-MM-DD end' },
        includeHourly: { type: 'BOOLEAN', description: 'True for hourly weather breakdown.' }
      },
      required: ['startDate', 'endDate']
    }
  }
];

export const EXTERNAL_TOOL_METADATA: Record<string, AIToolMetadata> = {
  getHolidays: {
    examples: [
      'Are there any public holidays tomorrow or this week?',
      'Kal ya is hafte koi chhutti ya festival hai kya?',
      'Check upcoming holidays for prep planning',
      'Is it a holiday this weekend?',
    ],
    notFor: 'Do not use for restaurant sales or weather forecasts.',
  },
  getWeather: {
    examples: [
      'What is the weather forecast for tomorrow?',
      'Kal barish hogi kya? Prep kitna rakhna chahiye?',
      'Check temperature and rain forecast for this weekend',
      'Will rain affect dine-in or delivery demand tomorrow?',
    ],
    notFor: 'Do not use for public holidays or historical sales.',
  },
};

