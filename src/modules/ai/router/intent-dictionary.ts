import { AIModuleName } from '../modules/ai-module.interface';

export interface ModuleKeywordRule {
  module: AIModuleName;
  priority: number;
  keywords: string[];
  patterns: RegExp[];
}

export const MODULE_INTENT_RULES: ModuleKeywordRule[] = [
  {
    module: 'products',
    priority: 11,
    keywords: [
      'product', 'products', 'menu item', 'menu items', 'dish', 'dishes', 'menu',
      'category', 'categories', 'add category', 'new category', 'create category', 'delete category',
      'add product', 'new product', 'create product', 'update price', 'change price',
      'change category', 'update category', 'move category', 'rename', 'counter', 'buffer',
      'delete product', 'remove product', 'active products', 'catalog', 'set price'
    ],
    patterns: [
      /\b(add|create|update|change|edit|modify|set|move|rename|delete|remove|list|show|increment|decrement|increase|decrease|reduce|raise|lower|replenish|deduct|bump|refill)\b.*\b(product|dish|item|price|category|counter|buffer|stock|menu)\b/i,
      /\b(category|counter|price|buffer|stock|availability|status)\s+of\b/i,
      /\bactive\s*products?\b/i
    ]
  },
  {
    module: 'finance',
    priority: 10,
    keywords: [
      'finance', 'profit', 'net profit', 'margin', 'profit margin', 'expense', 'expenses',
      'cogs', 'petty cash', 'till', 'reconciliation', 'cash drawer', 'tax liability',
      'ledger', 'transactions', 'overhead', 'p&l'
    ],
    patterns: [
      /\b(net\s*profit|profit\s*margin|p&l|cogs|petty\s*cash|till\s*reconciliation|tax\s*liability)\b/i,
      /\b(add|create|record|log|delete|remove|list|show)\b.*\b(expense|expenses|transaction|transactions)\b/i
    ]
  },
  {
    module: 'orders',
    priority: 10,
    keywords: [
      'pending order', 'pending orders', 'active order', 'active orders',
      'order status', 'ticket', 'orders from today', 'today orders', 'find order',
      'wait time', 'waiting time', 'prep time', 'preparation time', 'kitchen efficiency',
      'bottleneck', 'delayed order', 'on-time', 'order timing', 'serving time', 'completion time'
    ],
    patterns: [
      /\b(pending|active|open|ready|preparing|cancelled)\s*orders?\b/i,
      /\border\s*(status|#?\d+)\b/i,
      /\bticket\s*#?\d+\b/i,
      /\borders?\s*(from\s*)?today\b/i,
      /\b(wait|waiting|prep|preparation|serving|completion|processing)\s*times?\b/i,
      /\bkitchen\s*(efficiency|bottleneck|delay|delays|speed)\b/i
    ]
  },
  {
    module: 'tables',
    priority: 10,
    keywords: [
      'table', 'tables', 'seating', 'seat', 'seats', 'occupancy', 'occupied',
      'vacant', 'turnover', 'turn time', 'turn-time', 'turntime', 'table session',
      'table utilization', 'table usage', 'party size', 'table capacity',
      'table revenue', 'table hour', 'dine-in table', 'dine in table'
    ],
    patterns: [
      /\btables?\b/i,
      /\boccupan(cy|t)\b/i,
      /\bturn\s*over\b/i,
      /\bturn\s*time\b/i,
      /\butilization\b/i,
      /\bseat(s|ing)?\b/i,
      /\bparty\s*size\b/i,
      /\brevenue\s*per\s*table\b/i
    ]
  },
  {
    module: 'loyalty',
    priority: 10,
    keywords: [
      'loyalty', 'points', 'reward', 'rewards', 'punch card', 'punch', 'redeem',
      'redemption', 'loyalty member', 'loyalty members', 'loyalty customer', 'loyalty customers',
      'loyalty points', 'loyalty reward', 'loyalty rewards', 'bonus points', 'visit milestone'
    ],
    patterns: [
      /\bloyalty\b/i,
      /\b(points?|rewards?|punch\s*card|redemption)\b/i,
      /\b(add|create|update|edit|delete|remove|list|show)\b.*\b(reward|rewards)\b/i
    ]
  },
  {
    module: 'inventory',
    priority: 10,
    keywords: [
      'inventory', 'stock', 'stocks', 'ingredient', 'ingredients', 'raw material',
      'materials', 'low stock', 'out of stock', 'stockout', 'reorder level',
      'buffer quantity', 'remaining stock', 'stock quantity', 'wastage', 'spoilage',
      'purchase', 'purchases', 'grn', 'add ingredient', 'edit ingredient', 'delete ingredient'
    ],
    patterns: [
      /\binventor(y|ies)\b/i,
      /\blow\s*stock\b/i,
      /\bout\s*of\s*stock\b/i,
      /\bstock\s*(level|quantity|count)\b/i,
      /\bingredients?\b/i,
      /\braw\s*material\b/i,
      /\b(wastage|spoilage|grn|purchases?)\b/i,
      /\b(add|create|edit|update|delete|remove|log)\b.*\b(ingredient|wastage)\b/i
    ]
  },
  {
    module: 'knowledge',
    priority: 8,
    keywords: [
      'staff', 'employee', 'employees', 'waiter', 'waiters', 'chef', 'chefs',
      'operating hours', 'opening hour', 'closing hour', 'open time', 'close time',
      'timing', 'timings', 'store config', 'restaurant config', 'active staff',
      'category list', 'categories list', 'menu sections', 'operating time'
    ],
    patterns: [
      /\bstaff\b/i,
      /\bemployees?\b/i,
      /\bwaiters?\b/i,
      /\bchefs?\b/i,
      /\boperating\s*hours?\b/i,
      /\bopening\s*(time|hour)\b/i,
      /\bclosing\s*(time|hour)\b/i,
      /\bactive\s*staff\b/i
    ]
  },
  {
    module: 'external',
    priority: 9,
    keywords: [
      'weather', 'rain', 'raining', 'rainy', 'monsoon', 'temperature', 'forecast',
      'sunny', 'cloudy', 'holiday', 'holidays', 'festival', 'festivals',
      'public holiday', 'diwali', 'eid', 'christmas', 'new year', 'national holiday'
    ],
    patterns: [
      /\bweather\b/i,
      /\brain(y|fall|ing)?\b/i,
      /\btemperature\b/i,
      /\bforecast\b/i,
      /\bholidays?\b/i,
      /\bfestivals?\b/i,
      /\bpublic\s*holiday\b/i
    ]
  },
  {
    module: 'sales',
    priority: 5,
    keywords: [
      'sale', 'sales', 'revenue', 'income', 'earning', 'earnings', 'gross', 'net',
      'profit', 'aov', 'average order value', 'average ticket', 'order count',
      'orders', 'collection', 'gst', 'tax', 'cash', 'upi', 'card', 'payment',
      'cancellation', 'cancelled', 'top product', 'top products', 'best seller',
      'bestseller', 'bottom product', 'bottom products', 'worst seller', 'slow moving',
      'category performance', 'category sales', 'hourly sales', 'rush', 'peak hour',
      'peak rush', 'trend', 'comparison', 'compare', 'variance', 'business date'
    ],
    patterns: [
      /\bsales?\b/i,
      /\brevenues?\b/i,
      /\bearning(s)?\b/i,
      /\bgross\b/i,
      /\baov\b/i,
      /\baverage\s*order\b/i,
      /\border(s)?\b/i,
      /\bpayment(s)?\b/i,
      /\bcancell(ed|ation)\b/i,
      /\btop\s*(item|product|dish|seller)s?\b/i,
      /\bbest\s*seller(s)?\b/i,
      /\bbottom\s*(item|product|dish|seller)s?\b/i,
      /\bhourly\b/i,
      /\bpeak\s*(hour|rush)\b/i,
      /\bgst\b/i
    ]
  }
];

export const CROSS_MODULE_COMPOUND_TRIGGERS: Array<{
  modules: AIModuleName[];
  pattern: RegExp;
}> = [
  {
    // Demand forecasting / prep planning -> sales + external
    modules: ['sales', 'external'],
    pattern: /\b(forecast|predict|prep\s*(target|plan|list)|demand|tomorrow\s*(sales|rush|prep))\b/i
  },
  {
    // Revenue per table / table financial performance -> tables + sales
    modules: ['tables', 'sales'],
    pattern: /\b(table\s*revenue|revenue\s*per\s*table|most\s*profitable\s*table|top\s*tables?\s*by\s*revenue)\b/i
  },
  {
    // Prep list / dish stock planning -> inventory + sales
    modules: ['inventory', 'sales'],
    pattern: /\b(prep\s*ingredients|stock\s*needed|ingredient\s*usage|inventory\s*for\s*orders)\b/i
  }
];

export const FOLLOW_UP_PATTERNS: RegExp[] = [
  /\bwhat\s*about\b/i,
  /\bhow\s*about\b/i,
  /\band\s*(yesterday|tomorrow|last\s*week|last\s*month)\b/i,
  /\bcompare\s*that\b/i,
  /\bshow\s*more\b/i,
  /\bbreak\s*that\s*down\b/i,
  /\bwhy\s*(is\s*that|did\s*that\s*happen)\b/i,
  /\bfor\s*yesterday\b/i,
  /\bfor\s*last\s*week\b/i
];

