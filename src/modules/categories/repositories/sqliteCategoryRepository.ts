import { runSQLiteTransaction } from '../../../database/atomicSQLite';
import type { SmartFinSQLiteDatabase } from '../../../database/sqliteDatabase';
import {
  readString,
  resultSetToRows,
  type SQLiteRow,
} from '../../../database/sqliteRows';
import type { Category, CategoryType, MacroCategory } from '../types';

export type SqliteCategoryRepository = {
  deleteCategoryAndReassign: (
    categoryId: string,
    fallbackCategoryId: string,
  ) => Promise<void>;
  getCategories: () => Promise<Category[]>;
  saveCategories: (categories: Category[]) => Promise<void>;
};

function rowToCategory(row: SQLiteRow): Category {
  return {
    id: readString(row, 'id'),
    name: readString(row, 'name'),
    type: readString(row, 'type') as CategoryType,
    macroCategory: readString(row, 'macro_category') as MacroCategory,
    color: readString(row, 'color'),
  };
}

export function createSqliteCategoryRepository(
  database: SmartFinSQLiteDatabase,
): SqliteCategoryRepository {
  return {
    deleteCategoryAndReassign: async (categoryId, fallbackCategoryId) => {
      const updatedAt = new Date().toISOString();

      // One transaction, or part of the caller's: the AI plan already runs inside its own.
      await runSQLiteTransaction(database, function* () {
        yield {
          sql: `UPDATE transactions
          SET subcategory_id = NULL, updated_at = ?
          WHERE subcategory_id IN (
            SELECT id FROM subcategories WHERE category_id = ?
          );`,
          values: [updatedAt, categoryId],
        };
        yield {
          sql: `UPDATE transaction_splits
          SET subcategory_id = NULL, updated_at = ?
          WHERE subcategory_id IN (
            SELECT id FROM subcategories WHERE category_id = ?
          );`,
          values: [updatedAt, categoryId],
        };
        yield {
          sql: `UPDATE merchant_mappings
          SET subcategory_id = NULL, updated_at = ?
          WHERE subcategory_id IN (
            SELECT id FROM subcategories WHERE category_id = ?
          );`,
          values: [updatedAt, categoryId],
        };
        yield {
          sql: `UPDATE recurring_subscriptions
          SET subcategory_id = NULL, updated_at = ?
          WHERE subcategory_id IN (
            SELECT id FROM subcategories WHERE category_id = ?
          );`,
          values: [updatedAt, categoryId],
        };

        yield {
          sql: 'UPDATE transactions SET category_id = ?, updated_at = ? WHERE category_id = ?;',
          values: [fallbackCategoryId, updatedAt, categoryId],
        };
        yield {
          sql: 'UPDATE transaction_splits SET category_id = ?, updated_at = ? WHERE category_id = ?;',
          values: [fallbackCategoryId, updatedAt, categoryId],
        };
        yield {
          sql: 'UPDATE merchant_mappings SET category_id = ?, updated_at = ? WHERE category_id = ?;',
          values: [fallbackCategoryId, updatedAt, categoryId],
        };
        yield {
          sql: 'UPDATE envelopes SET category_id = ?, updated_at = ? WHERE category_id = ?;',
          values: [fallbackCategoryId, updatedAt, categoryId],
        };
        yield {
          sql: 'UPDATE recurring_subscriptions SET category_id = ?, updated_at = ? WHERE category_id = ?;',
          values: [fallbackCategoryId, updatedAt, categoryId],
        };

        yield {
          sql: 'DELETE FROM subcategories WHERE category_id = ?;',
          values: [categoryId],
        };
        yield {
          sql: 'DELETE FROM categories WHERE id = ?;',
          values: [categoryId],
        };
        return undefined;
      });
    },
    getCategories: async () => {
      const [resultSet] = await database.executeSql(
        `SELECT
          id,
          name,
          type,
          macro_category,
          color
        FROM categories
        ORDER BY name ASC;`,
      );

      return resultSetToRows(resultSet).map(rowToCategory);
    },
    saveCategories: async categories => {
      // All or none: ensureBaseCategories only creates the base set on an empty table, so a partial one would stay partial.
      await runSQLiteTransaction(database, function* () {
        for (const category of categories) {
          yield {
            sql: `INSERT OR REPLACE INTO categories (
              id,
              name,
              type,
              macro_category,
              color
            ) VALUES (?, ?, ?, ?, ?);`,
            values: [
              category.id,
              category.name,
              category.type,
              category.macroCategory,
              category.color,
            ],
          };
        }
        return undefined;
      });
    },
  };
}
