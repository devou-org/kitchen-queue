export const LOYALTY_TOOLS_DECLARATIONS = [
  {
    name: 'getLoyaltySummary',
    description:
      'Returns the restaurant loyalty program overview including program mode (POINTS or PUNCH_CARD), enabled status, earning rate, total loyalty members, total points issued/redeemed, and active rewards count.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'getLoyaltyCustomers',
    description:
      'Searches or lists loyalty program customers with their points balance, total visits, total spent, and unlocked rewards.',
    parameters: {
      type: 'OBJECT',
      properties: {
        search: { type: 'STRING', description: 'Optional search by customer name, phone, or email' },
        limit: { type: 'NUMBER', description: 'Max customers to return (default 20, max 50)' },
      },
    },
  },
  {
    name: 'getLoyaltyTransactions',
    description:
      'Lists loyalty points and visit transactions (EARN_POINTS, REDEEM_POINTS, EARN_VISIT, REDEEM_VISIT, REFUND_REDEEM_POINTS, ADJUSTMENT) with optional type or search filters.',
    parameters: {
      type: 'OBJECT',
      properties: {
        transaction_type: {
          type: 'STRING',
          description: 'Optional filter: ALL, EARN_POINTS, REDEEM_POINTS, EARN_VISIT, REDEEM_VISIT, ADJUSTMENT',
        },
        search: { type: 'STRING', description: 'Optional search by customer name, phone, or description' },
        limit: { type: 'NUMBER', description: 'Max transactions to return (default 25, max 50)' },
      },
    },
  },
  {
    name: 'listLoyaltyRewards',
    description: 'Lists all configured loyalty rewards (discounts and free items) with points required and eligibility rules.',
    parameters: {
      type: 'OBJECT',
      properties: {
        limit: { type: 'NUMBER', description: 'Max rewards to return (default 30)' },
      },
    },
  },
  {
    name: 'createLoyaltyReward',
    description:
      'Creates a confirmation card preview to add a new loyalty reward. Call this tool immediately when the user asks to create/add a loyalty reward (the UI handles user confirmation).',
    parameters: {
      type: 'OBJECT',
      properties: {
        name: { type: 'STRING', description: 'Reward title (e.g., "₹100 Off", "10% Discount", "Free Cold Coffee")' },
        points_required: { type: 'NUMBER', description: 'Points required to redeem (e.g., 100)' },
        reward_type: {
          type: 'STRING',
          enum: ['DISCOUNT_AMOUNT', 'DISCOUNT_PERCENTAGE', 'FREE_ITEM'],
          description: 'Type of reward benefit',
        },
        discount_value: { type: 'NUMBER', description: 'Discount amount in INR or percentage (0 for FREE_ITEM)' },
        min_purchase_amount: { type: 'NUMBER', description: 'Optional minimum order spend in INR (default 0)' },
        valid_until: { type: 'STRING', description: 'Optional YYYY-MM-DD expiration date' },
      },
      required: ['name', 'points_required', 'reward_type'],
    },
  },
  {
    name: 'updateLoyaltyReward',
    description:
      'Creates a confirmation card preview to update an existing loyalty reward by ID or name. Call this tool immediately when the user asks to edit/update a loyalty reward.',
    parameters: {
      type: 'OBJECT',
      properties: {
        reward_id_or_name: { type: 'STRING', description: 'UUID or exact/partial name of the reward to update' },
        name: { type: 'STRING', description: 'Updated reward name' },
        points_required: { type: 'NUMBER', description: 'Updated points required' },
        discount_value: { type: 'NUMBER', description: 'Updated discount amount or percentage' },
        min_purchase_amount: { type: 'NUMBER', description: 'Updated minimum order spend' },
        is_active: { type: 'BOOLEAN', description: 'Enable or disable the reward' },
        valid_until: { type: 'STRING', description: 'Updated YYYY-MM-DD expiration date' },
      },
      required: ['reward_id_or_name'],
    },
  },
  {
    name: 'deleteLoyaltyReward',
    description:
      'Creates a confirmation card preview to delete a loyalty reward by ID or name. Call this tool immediately when the user asks to remove/delete a loyalty reward.',
    parameters: {
      type: 'OBJECT',
      properties: {
        reward_id_or_name: { type: 'STRING', description: 'UUID or exact/partial name of the reward to delete' },
      },
      required: ['reward_id_or_name'],
    },
  },
];
