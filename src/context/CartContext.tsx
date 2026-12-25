import React, { createContext, useCallback, useContext, useState } from 'react';
import { toast } from 'sonner';

export interface CartItem {
  batchProductId: number;
  productId: number;
  name: string;
  unit: string;
  unitPrice: number;
  imageUrl: string;
  qty: number;
  maxRemaining: number;
}

interface CartState {
  batchId: number | null;
  batchName: string;
  storeName: string;
  items: CartItem[];
}

interface CartContextValue {
  cart: CartState;
  totalItems: number;
  totalAmount: number;
  addItem: (
    batchMeta: { batchId: number; batchName: string; storeName: string },
    item: Omit<CartItem, 'qty'>,
    delta?: number,
  ) => { conflict: boolean };
  replaceBatchAndAdd: (
    batchMeta: { batchId: number; batchName: string; storeName: string },
    item: Omit<CartItem, 'qty'>,
  ) => void;
  updateQty: (batchProductId: number, qty: number) => void;
  clearCart: () => void;
}

const EMPTY_CART: CartState = {
  batchId: null,
  batchName: '',
  storeName: '',
  items: [],
};

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [cart, setCart] = useState<CartState>(EMPTY_CART);

  const addItem = useCallback(
    (
      batchMeta: { batchId: number; batchName: string; storeName: string },
      item: Omit<CartItem, 'qty'>,
      delta = 1,
    ) => {
      if (cart.batchId !== null && cart.batchId !== batchMeta.batchId && cart.items.length > 0) {
        return { conflict: true };
      }

      setCart((prev) => {
        const existing = prev.items.find((i) => i.batchProductId === item.batchProductId);
        if (existing) {
          const nextQty = Math.min(item.maxRemaining, Math.max(0, existing.qty + delta));
          if (nextQty === 0) {
            const nextItems = prev.items.filter((i) => i.batchProductId !== item.batchProductId);
            return nextItems.length === 0 ? EMPTY_CART : { ...prev, items: nextItems };
          }
          if (existing.qty + delta > item.maxRemaining) {
            toast.warning(`Maksimal tersisa ${item.maxRemaining} ${item.unit} untuk produk ini.`);
          }
          return {
            batchId: batchMeta.batchId,
            batchName: batchMeta.batchName,
            storeName: batchMeta.storeName,
            items: prev.items.map((i) =>
              i.batchProductId === item.batchProductId
                ? { ...i, qty: nextQty, maxRemaining: item.maxRemaining }
                : i,
            ),
          };
        }

        if (delta <= 0 || item.maxRemaining <= 0) return prev;
        return {
          batchId: batchMeta.batchId,
          batchName: batchMeta.batchName,
          storeName: batchMeta.storeName,
          items: [...prev.items, { ...item, qty: Math.min(delta, item.maxRemaining) }],
        };
      });

      return { conflict: false };
    },
    [cart.batchId, cart.items.length],
  );

  const replaceBatchAndAdd = useCallback(
    (
      batchMeta: { batchId: number; batchName: string; storeName: string },
      item: Omit<CartItem, 'qty'>,
    ) => {
      if (item.maxRemaining <= 0) return;
      setCart({
        batchId: batchMeta.batchId,
        batchName: batchMeta.batchName,
        storeName: batchMeta.storeName,
        items: [{ ...item, qty: 1 }],
      });
      toast.success(`Keranjang dialihkan ke ${batchMeta.batchName}.`);
    },
    [],
  );

  const updateQty = useCallback((batchProductId: number, qty: number) => {
    setCart((prev) => {
      if (qty <= 0) {
        const nextItems = prev.items.filter((i) => i.batchProductId !== batchProductId);
        return nextItems.length === 0 ? EMPTY_CART : { ...prev, items: nextItems };
      }
      return {
        ...prev,
        items: prev.items.map((i) =>
          i.batchProductId === batchProductId
            ? { ...i, qty: Math.min(i.maxRemaining, qty) }
            : i,
        ),
      };
    });
  }, []);

  const clearCart = useCallback(() => {
    setCart(EMPTY_CART);
  }, []);

  const totalItems = cart.items.reduce((sum, i) => sum + i.qty, 0);
  const totalAmount = cart.items.reduce((sum, i) => sum + i.qty * i.unitPrice, 0);

  return (
    <CartContext.Provider
      value={{
        cart,
        totalItems,
        totalAmount,
        addItem,
        replaceBatchAndAdd,
        updateQty,
        clearCart,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}
