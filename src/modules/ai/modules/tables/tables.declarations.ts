import type { AIToolMetadata } from '../ai-module.interface';

export const TABLES_TOOLS_DECLARATIONS = [
  {
    name: 'getTableOccupancy',
    description: 'Returns table occupancy rate, total tables, occupied tables, and available tables for a date range.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
        date_to: { type: 'STRING', description: 'YYYY-MM-DD end' }
      }
    }
  },
  {
    name: 'getTableTurnover',
    description: 'Returns table turnover rate, total completed table sessions, and average turn time in minutes.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
        date_to: { type: 'STRING', description: 'YYYY-MM-DD end' }
      }
    }
  },
  {
    name: 'getAverageTableTurnTime',
    description: 'Returns average, fastest, and slowest table turn times in minutes for closed table sessions.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
        date_to: { type: 'STRING', description: 'YYYY-MM-DD end' }
      }
    }
  },
  {
    name: 'getTableUtilization',
    description: 'Returns total available table hours, occupied table hours, and utilization percentage.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
        date_to: { type: 'STRING', description: 'YYYY-MM-DD end' }
      }
    }
  },
  {
    name: 'getTableUsageByHour',
    description: 'Returns hourly breakdown (0-23) of table sessions and occupancy percentage.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
        date_to: { type: 'STRING', description: 'YYYY-MM-DD end' }
      }
    }
  },
  {
    name: 'getTablePerformance',
    description: 'Returns table-by-table performance stats including sessions, revenue, party size, and turn time.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
        date_to: { type: 'STRING', description: 'YYYY-MM-DD end' }
      }
    }
  },
  {
    name: 'getTopTablesByRevenue',
    description: 'Returns top tables ranked by revenue generated.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
        date_to: { type: 'STRING', description: 'YYYY-MM-DD end' },
        limit: { type: 'NUMBER', description: 'Number of top tables to return' }
      }
    }
  },
  {
    name: 'getBottomTablesByRevenue',
    description: 'Returns lowest revenue-generating tables for optimization analysis.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
        date_to: { type: 'STRING', description: 'YYYY-MM-DD end' },
        limit: { type: 'NUMBER', description: 'Number of bottom tables to return' }
      }
    }
  },
  {
    name: 'getTableCapacityPerformance',
    description: 'Returns seat utilization efficiency by comparing average party size to table capacity.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
        date_to: { type: 'STRING', description: 'YYYY-MM-DD end' }
      }
    }
  },
  {
    name: 'getRevenuePerTableHour',
    description: 'Returns total table revenue, total occupied table hours, and revenue per table hour.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
        date_to: { type: 'STRING', description: 'YYYY-MM-DD end' }
      }
    }
  },
  {
    name: 'getTableOperationsInsights',
    description:
      'Returns comprehensive table performance & occupancy timing in HH:MM (avg/min/max/median occupancy, turnover rate, utilization %, orders/hour, per-table wait/prep/serving/occupancy times, and long-occupancy anomaly flags).',
    parameters: {
      type: 'OBJECT',
      properties: {
        date_from: { type: 'STRING', description: 'YYYY-MM-DD start date (defaults to today)' },
        date_to: { type: 'STRING', description: 'YYYY-MM-DD end date (defaults to today)' }
      }
    }
  }
];

export const TABLES_TOOL_METADATA: Record<string, AIToolMetadata> = {
  getTableOccupancy: {
    examples: [
      'How many tables are occupied right now?',
      'Kitne tables abhi khali hain?',
      'Current table occupancy rate today',
      'Are there free tables available?',
    ],
    notFor: 'Do not use for historical turn time or per-table revenue.',
  },
  getTableTurnover: {
    examples: [
      'What is our table turnover rate this week?',
      'Ek table din mein kitni baar turn hoti hai?',
      'How many completed table sessions did we have today?',
      'Table turnover stats for yesterday',
    ],
    notFor: 'Do not use for current live occupancy.',
  },
  getAverageTableTurnTime: {
    examples: [
      'How long do guests stay at a table on average?',
      'Average table turn time kitna hai?',
      'Fastest and slowest table turn time today',
      'Average dining duration per session',
    ],
    notFor: 'Do not use for kitchen food preparation time.',
  },
  getTableUtilization: {
    examples: [
      'What is our table utilization percentage?',
      'Tables kitne percent utilize ho rahe hain?',
      'Occupied vs available table hours this week',
      'Are our dining tables underutilized?',
    ],
    notFor: 'Do not use for seat capacity vs party size.',
  },
  getTableUsageByHour: {
    examples: [
      'Which hours are tables busiest?',
      'Kis time par sabse zyada tables full rehte hain?',
      'Hourly table usage breakdown today',
      'Peak dining hours for tables',
    ],
    notFor: 'Do not use for hourly revenue totals.',
  },
  getTablePerformance: {
    examples: [
      'Show performance for every table',
      'Har table ka revenue aur sessions dikhao',
      'Compare all tables by revenue and turn time',
      'Table-by-table breakdown this week',
    ],
    notFor: 'Do not use for kitchen prep times.',
  },
  getTopTablesByRevenue: {
    examples: [
      'Which tables earn the highest revenue?',
      'Sabse zyada kamai wali tables kaunsi hain?',
      'Top 5 revenue generating tables this month',
      'Best performing dine-in tables',
    ],
    notFor: 'Do not use for lowest earning tables.',
  },
  getBottomTablesByRevenue: {
    examples: [
      'Which tables generate the least revenue?',
      'Sabse kam revenue wali tables kaunsi hain?',
      'Bottom performing tables this week',
      'Underperforming dine-in tables',
    ],
    notFor: 'Do not use for top earning tables.',
  },
  getTableCapacityPerformance: {
    examples: [
      'Are 4-seater tables being used by 2-person parties?',
      'Seat utilization aur party size match kaisa hai?',
      'Compare average party size vs table capacity',
      'Are we wasting seats on big tables?',
    ],
    notFor: 'Do not use for table revenue.',
  },
  getRevenuePerTableHour: {
    examples: [
      'What is our revenue per table hour?',
      'Har table se per hour kitna revenue aa raha hai?',
      'Calculate revenue per occupied table hour this week',
      'Dine-in table yield per hour',
    ],
    notFor: 'Do not use for AOV or total sales.',
  },
  getTableOperationsInsights: {
    examples: [
      'Which tables have unusually long occupancy or serving delays?',
      'Table 4 par itna zyada time kyun lag raha hai?',
      'Give me full table occupancy, wait, prep, and serving times in HH:MM',
      'Compare table efficiency and detect slow tables',
    ],
    notFor: 'Do not use for item-level kitchen preparation bottlenecks.',
  },
};

