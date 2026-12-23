import { IAIModule, AIModuleName, AIExecutionContext, AIToolMetadata } from '../ai-module.interface';
import { PRODUCTS_TOOLS_DECLARATIONS, PRODUCTS_TOOL_METADATA } from './products.declarations';
import { ProductsService } from '@/modules/products/products.service';
import { getCategories } from '@/lib/db';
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
    const { restaurantId } = context;

    switch (functionName) {
      case 'listProducts': {
        const products = await ProductsService.listProducts(restaurantId, args || {});
        return { total: products.length, products };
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

      case 'createProduct':
      case 'updateProduct':
      case 'deleteProduct':
      case 'createCategory':
      case 'deleteCategory':
        throw new AIAgentError('FORBIDDEN', 'Mutating tools must be executed through approved tool calls.', undefined, 403);

      default:
        throw new Error(`Tool function "${functionName}" is not handled by ProductsAIModule.`);
    }
  }
}
