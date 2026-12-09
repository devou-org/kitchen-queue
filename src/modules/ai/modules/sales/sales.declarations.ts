import type { AIToolMetadata } from '../ai-module.interface';

export const SALES_TOOLS_DECLARATIONS = [
  {
    name: 'getSalesSummary',
    description: 'Returns gross & paid revenue, order counts, subtotal, GST (collected for REGULAR or payable for COMPOSITION depending on restaurant setup), AOV, cancellation rate, and payment method breakdown (CASH, UPI, CARD, etc.).',
    parameters: {
      type: 'OBJECT',
      properties: {
        date_from: { type: 'STRING', description: 'YYYY-MM-DD start date' },
        date_to: { type: 'STRING', description: 'YYYY-MM-DD end date' }
      }
    }
  },
  {
    name: 'getSalesTrend',
    description: 'Returns daily/weekly/monthly sales trend, order counts, and revenue breakdown.',
    parameters: {
      type: 'OBJECT',
      properties: {
        period: { type: 'STRING', enum: ['daily', 'weekly', 'monthly'], description: 'Trend granularity' },
        date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
        date_to: { type: 'STRING', description: 'YYYY-MM-DD end' }
      }
    }
  },
  {
    name: 'getHourlySales',
    description: 'Returns hourly sales and order counts (0-23) for peak rush analysis.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
        date_to: { type: 'STRING', description: 'YYYY-MM-DD end' }
      }
    }
  },
  {
    name: 'getTopProducts',
    description: 'Returns highest performing products by quantity sold and revenue.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
        date_to: { type: 'STRING', description: 'YYYY-MM-DD end' },
        limit: { type: 'INTEGER', description: 'Max items to return (default 10)' }
      }
    }
  },
  {
    name: 'getBottomProducts',
    description: 'Returns lowest performing menu items or zero sales items.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
        date_to: { type: 'STRING', description: 'YYYY-MM-DD end' },
        limit: { type: 'INTEGER', description: 'Max items to return (default 10)' }
      }
    }
  },
  {
    name: 'getCategoryPerformance',
    description: 'Returns sales breakdown by menu section/category.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
        date_to: { type: 'STRING', description: 'YYYY-MM-DD end' }
      }
    }
  },
  {
    name: 'getAverageOrderValue',
    description: 'Returns Average Order Value (AOV) and revenue over a date range.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
        date_to: { type: 'STRING', description: 'YYYY-MM-DD end' }
      }
    }
  },
  {
    name: 'getCancellationRate',
    description: 'Returns cancellation stats, cancelled order count, % and revenue lost. Defaults to today date if date_from and date_to are omitted.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date_from: { type: 'STRING', description: 'YYYY-MM-DD start date (optional, defaults to today)' },
        date_to: { type: 'STRING', description: 'YYYY-MM-DD end date (optional, defaults to today)' }
      }
    }
  },
  {
    name: 'comparePeriods',
    description: 'Compares revenue, order volume, AOV between two date ranges with variance %.',
    parameters: {
      type: 'OBJECT',
      properties: {
        period1_from: { type: 'STRING', description: 'Period 1 YYYY-MM-DD start' },
        period1_to: { type: 'STRING', description: 'Period 1 YYYY-MM-DD end' },
        period2_from: { type: 'STRING', description: 'Period 2 YYYY-MM-DD start' },
        period2_to: { type: 'STRING', description: 'Period 2 YYYY-MM-DD end' }
      },
      required: ['period1_from', 'period1_to', 'period2_from', 'period2_to']
    }
  }
];

export const SALES_TOOL_METADATA: Record<string, AIToolMetadata> = {
  getSalesSummary: {
    examples: [
      'How much did we sell today?',
      'Aaj ki total sale aur revenue kitni hai?',
      'Give me yesterday sales summary with UPI and cash split',
      'What is our GST collected and paid order count this week?',
    ],
    notFor: 'Do not use for net profit, expenses, or itemized dish rankings.',
  },
  getSalesTrend: {
    examples: [
      'Show daily sales trend for the last 7 days',
      'Is mahine ki weekly revenue growth dikhao',
      'How has our revenue trended over the past month?',
      'Monthly sales graph for this quarter',
    ],
    notFor: 'Do not use for single-day totals or hour-by-hour breakdowns.',
  },
  getHourlySales: {
    examples: [
      'What time of day do we make the most sales?',
      'Peak rush hours kab hote hain?',
      'Show hourly sales breakdown for yesterday',
      'Which hours had the highest order volume today?',
    ],
    notFor: 'Do not use for table occupancy by hour or kitchen delay bottlenecks.',
  },
  getTopProducts: {
    examples: [
      'What are our top 5 best selling items this week?',
      'Sabse zyada bikne wali dishes kaunsi hain?',
      'Top selling products today by quantity and revenue',
      'Which dishes sold the most last week?',
    ],
    notFor: 'Do not use for listing all menu items or updating product prices.',
  },
  getBottomProducts: {
    examples: [
      'Which menu items are selling the least?',
      'Sabse kam bikne wale items dikhao',
      'Show bottom 5 slowest moving dishes this month',
      'Which items had zero or very low sales?',
    ],
    notFor: 'Do not use for low-stock ingredients.',
  },
  getCategoryPerformance: {
    examples: [
      'Which menu category brings the most revenue?',
      'Category wise sales breakdown dikhao',
      'Compare Mains vs Beverages sales this week',
      'How did Desserts perform yesterday?',
    ],
    notFor: 'Do not use for listing categories without sales data.',
  },
  getAverageOrderValue: {
    examples: [
      'What is our average order value this week?',
      'AOV kitna chal raha hai aaj?',
      'Average bill size per customer yesterday',
      'Did our AOV improve this month?',
    ],
    notFor: 'Do not use for total expense or table turn time.',
  },
  getCancellationRate: {
    examples: [
      'How many orders were cancelled today?',
      'Cancellation rate aur lost revenue kitna hai?',
      'Analyze our order cancellation percentage this week',
      'Aaj kitne orders cancel hue?',
    ],
    notFor: 'Do not use for listing individual order details.',
  },
  comparePeriods: {
    examples: [
      'Compare yesterday vs today sales',
      'Is hafte aur pichle hafte ki sale compare karo',
      'How does this week revenue compare to last week?',
      'Did we sell more today than yesterday?',
    ],
    notFor: 'Do not use for single-period summaries without comparison.',
  },
};

