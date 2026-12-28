import type { Product } from '../domain/types';
import { isValidDateOnly, localDateKey } from '../utils/dates';

export function sixMonthExpiryThreshold(now = new Date()): string {
  const threshold = new Date(now.getFullYear(), now.getMonth() + 6, 1);
  const lastDay = new Date(threshold.getFullYear(), threshold.getMonth() + 1, 0).getDate();
  threshold.setDate(Math.min(now.getDate(), lastDay));
  return localDateKey(threshold);
}

export function isExpiryAtLeastSixMonths(expiry: string, now = new Date()): boolean {
  return isValidDateOnly(expiry) && expiry >= sixMonthExpiryThreshold(now);
}

const normalizeIngredient = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase().replace(/\s+/g, ' ');

export function earlierExpiryAlternatives(product: Product, products: Product[], now = new Date()): Product[] {
  const today = localDateKey(now);
  if (!isValidDateOnly(product.expiry) || product.expiry <= today || !product.activeIngredients?.length) return [];
  const ingredients = new Set(product.activeIngredients.map(normalizeIngredient).filter(Boolean));
  if (!ingredients.size) return [];
  return products.filter(candidate => {
    // This is a stock-expiry review, not a therapeutic substitution.
    // Never favor expired, unverified, inactive or differently composed stock.
    const candidateIngredients = new Set((candidate.activeIngredients ?? []).map(normalizeIngredient).filter(Boolean));
    return candidate.id !== product.id &&
      !candidate.archivedAt && candidate.itemType !== 'Servicio' && candidate.itemType !== 'Insumo' &&
      Number.isFinite(candidate.stock) && candidate.stock > 0 &&
      isValidDateOnly(candidate.expiry) && candidate.expiry > today &&
      candidate.expiry < product.expiry &&
      candidateIngredients.size === ingredients.size &&
      [...candidateIngredients].every(ingredient => ingredients.has(ingredient));
  }).sort((a, b) => a.expiry.localeCompare(b.expiry));
}
