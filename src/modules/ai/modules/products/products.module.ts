import { IAIModule, AIModuleName, AIExecutionContext, AIToolMetadata } from '../ai-module.interface';
import { PRODUCTS_TOOLS_DECLARATIONS, PRODUCTS_TOOL_METADATA } from './products.declarations';
import { ProductsService } from '@/modules/products/products.service';
import { getCategories } from '@/lib/db';
import { AIConfirmationService } from '../../security/ai-confirmation.service';
import { AIAgentError } from '../../errors/ai-error-handler';

export class ProductsAIModule implements IAIModule {
  readonly name: AIModuleName = 'products';
  readonly description = 'Menu product catalog management: list active products, create, update prices/status, and safely delete products with confirmation.';

  getFunctionDeclarations(): any[] {
    return PRODUCTS_TOOLS_DECLARATIONS;
  }

  getToolMetadata(): Record<string, AIToolMetadata> {
    return PRODUCTS_TOOL_METADATA;
  }

  async execute(functionName: string, args: any, context: AIExecutionContext): Promise<any> {
    const { restaurantId, userId = 'admin', sessionId } = context;

    switch (functionName) {
      case 'listProducts': {
        const products = await ProductsService.listProducts(restaurantId, args || {});
        return { total: products.length, products };
      }

      case 'createProduct': {
        const name = String(args?.name || '').trim();
        const price = Number(args?.price);
        if (!name || Number.isNaN(price) || price < 0) {
          throw new AIAgentError('VALIDATION_ERROR', 'Please provide a valid product name and non-negative price.');
        }

        const stockQty = args?.stock_quantity !== undefined ? Number(args.stock_quantity) : 0;
        const bufferQty = args?.buffer_quantity !== undefined ? Number(args.buffer_quantity) : 5;
        const counterVal = args?.counter?.trim() || '';
        const categoryVal = args?.category?.trim() || 'General';

        const pending = await AIConfirmationService.createPendingAction({
          restaurantId,
          userId,
          sessionId,
          toolName: 'createProduct',
          actionType: 'CREATE',
          args: {
            name,
            price,
            category: categoryVal,
            counter: counterVal,
            description: args?.description?.trim() || '',
            stock_quantity: stockQty,
            buffer_quantity: bufferQty,
            status: args?.status,
            is_active: args?.is_active !== false,
          },
          preview: {
            title: 'Create Product',
            recordName: name,
            fields: [
              { label: 'Item', value: name },
              { label: 'Category', value: categoryVal },
              ...(counterVal ? [{ label: 'Counter', value: counterVal }] : []),
              { label: 'Price', value: `₹${price}` },
              { label: 'Stock / Buffer', value: `${stockQty} / ${bufferQty}` },
              { label: 'Status', value: args?.status || (stockQty <= 0 ? 'OUT_OF_STOCK' : 'AVAILABLE') },
            ],
          },
        });

        return {
          confirmation_required: true,
          action_id: pending.id,
          action_type: 'CREATE',
          preview: pending.preview_json,
          message: `Confirmation required to create product "${name}" at ₹${price}.`,
        };
      }

      case 'updateProduct': {
        const target = String(args?.product_name_or_id || '').trim();
        if (!target) {
          throw new AIAgentError('VALIDATION_ERROR', 'Please specify which product to update.');
        }

        const current = await ProductsService.findProduct(restaurantId, target);
        if (!current) {
          throw new AIAgentError('NOT_FOUND', `Could not find an active product matching "${target}".`);
        }

        const fields: Array<{ label: string; current?: string; proposed?: string }> = [];
        const updates: Record<string, any> = {};

        if (args.name !== undefined && String(args.name).trim() !== current.name) {
          updates.name = String(args.name).trim();
          fields.push({ label: 'Name', current: current.name, proposed: updates.name });
        }
        if (args.description !== undefined && String(args.description).trim() !== current.description) {
          updates.description = String(args.description).trim();
          fields.push({ label: 'Description', current: current.description || '—', proposed: updates.description });
        }
        if (args.price !== undefined && Number(args.price) !== current.price) {
          const newPrice = Number(args.price);
          if (Number.isNaN(newPrice) || newPrice < 0) {
            throw new AIAgentError('VALIDATION_ERROR', 'New price must be a valid non-negative number.');
          }
          updates.price = newPrice;
          fields.push({ label: 'Price', current: `₹${current.price}`, proposed: `₹${newPrice}` });
        }
        if (args.category !== undefined && String(args.category).trim() !== current.category) {
          updates.category = String(args.category).trim();
          fields.push({ label: 'Category', current: current.category || 'None', proposed: updates.category });
        }
        if (args.counter !== undefined && String(args.counter).trim() !== current.counter) {
          updates.counter = String(args.counter).trim();
          fields.push({ label: 'Counter', current: current.counter || 'Unassigned', proposed: updates.counter });
        }
        if (args.stock_quantity !== undefined || args.stock_delta !== undefined) {
          const newStock = args.stock_quantity !== undefined
            ? Number(args.stock_quantity)
            : current.stock_quantity + Number(args.stock_delta);
          if (Number.isNaN(newStock) || newStock < 0) {
            throw new AIAgentError('VALIDATION_ERROR', 'Stock quantity must be a valid non-negative number.');
          }
          if (newStock !== current.stock_quantity) {
            updates.stock_quantity = newStock;
            fields.push({ label: 'Stock', current: String(current.stock_quantity), proposed: String(newStock) });
          }
        }
        if (args.buffer_quantity !== undefined && Number(args.buffer_quantity) !== current.buffer_quantity) {
          const newBuf = Number(args.buffer_quantity);
          if (Number.isNaN(newBuf) || newBuf < 0) {
            throw new AIAgentError('VALIDATION_ERROR', 'Buffer quantity must be a valid non-negative number.');
          }
          updates.buffer_quantity = newBuf;
          fields.push({ label: 'Buffer', current: String(current.buffer_quantity), proposed: String(newBuf) });
        }
        if (args.status !== undefined && args.status !== current.status) {
          updates.status = args.status;
          fields.push({ label: 'Status', current: current.status, proposed: args.status });
        } else if (args.status === undefined && (updates.stock_quantity !== undefined || updates.buffer_quantity !== undefined)) {
          const effectiveStock = updates.stock_quantity ?? current.stock_quantity;
          const effectiveBuffer = updates.buffer_quantity ?? current.buffer_quantity;
          const computedStatus = effectiveStock <= 0 ? 'OUT_OF_STOCK' : effectiveStock <= effectiveBuffer ? 'LOW_STOCK' : 'AVAILABLE';
          if (computedStatus !== current.status) {
            updates.status = computedStatus;
            fields.push({ label: 'Status', current: current.status, proposed: computedStatus });
          }
        }
        if (args.is_active !== undefined && Boolean(args.is_active) !== current.is_active) {
          updates.is_active = Boolean(args.is_active);
          fields.push({
            label: 'Active',
            current: current.is_active ? 'Active' : 'Inactive',
            proposed: updates.is_active ? 'Active' : 'Inactive',
          });
        }

        if (fields.length === 0) {
          return { message: `No changes detected for "${current.name}".` };
        }

        const pending = await AIConfirmationService.createPendingAction({
          restaurantId,
          userId,
          sessionId,
          toolName: 'updateProduct',
          actionType: 'UPDATE',
          args: { productId: current.id, productName: current.name, updates },
          preview: {
            title: `Update ${current.name}`,
            recordName: current.name,
            fields,
          },
        });

        return {
          confirmation_required: true,
          action_id: pending.id,
          action_type: 'UPDATE',
          preview: pending.preview_json,
          message: `Confirmation required to update "${current.name}".`,
        };
      }

      case 'deleteProduct': {
        const target = String(args?.product_name_or_id || '').trim();
        if (!target) {
          throw new AIAgentError('VALIDATION_ERROR', 'Please specify which product to delete.');
        }

        const current = await ProductsService.findProduct(restaurantId, target);
        if (!current) {
          throw new AIAgentError('NOT_FOUND', `Could not find an active product matching "${target}".`);
        }

        const pending = await AIConfirmationService.createPendingAction({
          restaurantId,
          userId,
          sessionId,
          toolName: 'deleteProduct',
          actionType: 'DELETE',
          args: { productId: current.id, productName: current.name },
          preview: {
            title: 'Confirm Product Deletion',
            recordName: current.name,
            description: `Are you sure you want to delete ${current.name}?`,
            consequences:
              'Only this selected product will be removed from the active menu. Its category, historical orders, and inventory records will not be affected.',
            fields: [
              { label: 'Product', value: current.name },
              { label: 'Category', value: current.category || 'Uncategorized' },
              { label: 'Price', value: `₹${current.price}` },
            ],
          },
        });

        return {
          confirmation_required: true,
          action_id: pending.id,
          action_type: 'DELETE',
          preview: pending.preview_json,
          message: `Explicit confirmation required to delete "${current.name}".`,
        };
      }

      case 'listCategories': {
        const categories = await getCategories(restaurantId);
        return {
          total: categories.length,
          categories: categories.map((c: any) => ({
            id: c.id,
            name: c.name,
            sort_order: Number(c.sort_order ?? 0),
          })),
        };
      }

      case 'createCategory': {
        const name = String(args?.name || '').trim();
        if (!name) {
          throw new AIAgentError('VALIDATION_ERROR', 'Please provide a valid category name.');
        }

        const existingCategories = await getCategories(restaurantId);
        const existing = existingCategories.find(
          (c: any) => String(c.name || '').trim().toLowerCase() === name.toLowerCase()
        );
        if (existing) {
          return { message: `Category "${existing.name}" already exists.` };
        }

        const pending = await AIConfirmationService.createPendingAction({
          restaurantId,
          userId,
          sessionId,
          toolName: 'createCategory',
          actionType: 'CREATE',
          args: { name },
          preview: {
            title: 'Create Category',
            recordName: name,
            fields: [{ label: 'Category Name', value: name }],
          },
        });

        return {
          confirmation_required: true,
          action_id: pending.id,
          action_type: 'CREATE',
          preview: pending.preview_json,
          message: `Confirmation required to create menu category "${name}".`,
        };
      }

      case 'deleteCategory': {
        const target = String(args?.category_name_or_id || '').trim();
        if (!target) {
          throw new AIAgentError('VALIDATION_ERROR', 'Please specify which category to delete.');
        }

        const existingCategories = await getCategories(restaurantId);
        const match = existingCategories.find(
          (c: any) => c.id === target || String(c.name || '').trim().toLowerCase() === target.toLowerCase()
        );
        if (!match) {
          throw new AIAgentError('NOT_FOUND', `Could not find a category matching "${target}".`);
        }

        const pending = await AIConfirmationService.createPendingAction({
          restaurantId,
          userId,
          sessionId,
          toolName: 'deleteCategory',
          actionType: 'DELETE',
          args: { categoryId: match.id, categoryName: match.name },
          preview: {
            title: 'Confirm Category Deletion',
            recordName: match.name,
            description: `Are you sure you want to delete the "${match.name}" category?`,
            consequences: 'Products in this category will be reassigned to "General".',
            fields: [{ label: 'Category', value: match.name }],
          },
        });

        return {
          confirmation_required: true,
          action_id: pending.id,
          action_type: 'DELETE',
          preview: pending.preview_json,
          message: `Explicit confirmation required to delete category "${match.name}".`,
        };
      }

      default:
        throw new Error(`Tool function "${functionName}" is not handled by ProductsAIModule.`);
    }
  }
}

