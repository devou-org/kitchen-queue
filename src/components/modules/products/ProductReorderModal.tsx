'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUp, ArrowDown, ListOrdered, X, Loader2, Check, GripVertical, Utensils } from 'lucide-react';
import toast from 'react-hot-toast';
import { Product } from '@/types';
import { formatPrice } from '@/lib/format';

interface ProductReorderModalProps {
  isOpen: boolean;
  onClose: () => void;
  slug: string;
  products: Product[];
  onReordered?: () => void;
}

export function ProductReorderModal({
  isOpen,
  onClose,
  slug,
  products,
  onReordered,
}: ProductReorderModalProps) {
  const [mounted, setMounted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [orderedProducts, setOrderedProducts] = useState<Product[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [draggedId, setDraggedId] = useState<string | null>(null);

  const cleanSlug = useMemo(() => {
    const s = (Array.isArray(slug) ? slug[0] : slug || '') as string;
    return s.replace(/[\[\]'"]/g, '').trim();
  }, [slug]);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (isOpen) {
      const STATUS_ORDER: Record<string, number> = { AVAILABLE: 1, LOW_STOCK: 2, OUT_OF_STOCK: 3 };
      const sorted = [...products]
        .filter((p) => p.is_active !== false)
        .sort((a, b) => {
          const statusDiff = (STATUS_ORDER[a.status] ?? 4) - (STATUS_ORDER[b.status] ?? 4);
          if (statusDiff !== 0) return statusDiff;
          const aOrder = a.sort_order ?? 0;
          const bOrder = b.sort_order ?? 0;
          if (aOrder > 0 && bOrder > 0 && aOrder !== bOrder) return aOrder - bOrder;
          if (aOrder > 0 && bOrder <= 0) return -1;
          if (bOrder > 0 && aOrder <= 0) return 1;
          return a.name.localeCompare(b.name);
        });
      setOrderedProducts(sorted);
      setSelectedCategory('All');
      setIsDirty(false);
    }
  }, [isOpen, products]);

  const categories = useMemo(() => {
    const cats = Array.from(new Set(orderedProducts.map((p) => p.category || 'General')));
    return ['All', ...cats];
  }, [orderedProducts]);

  const visibleProducts = useMemo(() => {
    if (selectedCategory === 'All') return orderedProducts;
    return orderedProducts.filter((p) => (p.category || 'General') === selectedCategory);
  }, [orderedProducts, selectedCategory]);

  const swapIds = (idA: string, idB: string) => {
    const idxA = orderedProducts.findIndex((p) => p.id === idA);
    const idxB = orderedProducts.findIndex((p) => p.id === idB);
    if (idxA === -1 || idxB === -1 || idxA === idxB) return;

    const next = [...orderedProducts];
    const [moved] = next.splice(idxA, 1);
    next.splice(idxB, 0, moved);
    setOrderedProducts(next);
    setIsDirty(true);
  };

  const handleMoveVisible = (visibleIdx: number, direction: 'up' | 'down') => {
    const targetIdx = direction === 'up' ? visibleIdx - 1 : visibleIdx + 1;
    if (targetIdx < 0 || targetIdx >= visibleProducts.length) return;
    swapIds(visibleProducts[visibleIdx].id, visibleProducts[targetIdx].id);
  };

  const handleSaveAndClose = async () => {
    if (!isDirty) {
      onClose();
      return;
    }

    setSaving(true);
    try {
      const orderedProductIds = orderedProducts.map((p) => p.id);
      const res = await fetch('/api/products/reorder', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-restaurant-slug': cleanSlug,
          Authorization: `Bearer ${
            localStorage.getItem('admin_token') ||
            localStorage.getItem('staff_token') ||
            localStorage.getItem('auth_token') ||
            ''
          }`,
        },
        body: JSON.stringify({ orderedProductIds }),
      });
      const data = await res.json();
      if (data.success) {
        setIsDirty(false);
        if (onReordered) onReordered();
        toast.success('Menu item order saved');
        onClose();
      } else {
        toast.error(data.error || 'Failed to save menu item order');
      }
    } catch {
      toast.error('Error saving menu item order');
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen || !mounted) return null;

  return createPortal(
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(15, 23, 42, 0.5)',
        backdropFilter: 'blur(4px)',
        padding: '16px',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '580px',
          maxHeight: '85vh',
          background: '#FFFFFF',
          borderRadius: '18px',
          border: '1px solid #E2E8F0',
          boxShadow: '0 24px 54px rgba(15, 23, 42, 0.2)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid #F1F5F9',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '10px',
                background: 'rgba(var(--primary-rgb, 5, 150, 105), 0.1)',
                color: 'var(--primary, #059669)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ListOrdered size={18} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#0F172A' }}>
                Reorder Menu Items
              </h3>
              <p style={{ margin: 0, fontSize: '12px', color: '#64748B' }}>
                Applies to Customer Menu &amp; POS display order
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            style={{
              background: '#F8FAFC',
              border: '1px solid #E2E8F0',
              borderRadius: '8px',
              padding: '6px',
              cursor: 'pointer',
              color: '#64748B',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Category Filter Pills */}
        {categories.length > 2 && (
          <div
            style={{
              padding: '12px 20px',
              borderBottom: '1px solid #F1F5F9',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              overflowX: 'auto',
              flexShrink: 0,
              background: '#F8FAFC',
            }}
          >
            {categories.map((cat) => {
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  style={{
                    padding: '5px 12px',
                    borderRadius: '9999px',
                    fontSize: '12px',
                    fontWeight: active ? 700 : 500,
                    whiteSpace: 'nowrap',
                    cursor: 'pointer',
                    border: active ? '1px solid var(--primary, #059669)' : '1px solid #E2E8F0',
                    background: active ? 'var(--primary, #059669)' : '#FFFFFF',
                    color: active ? '#FFFFFF' : '#475569',
                  }}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        )}

        {/* Items List */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '12px 20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          {visibleProducts.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '32px 12px', color: '#64748B', fontSize: '13px' }}>
              No active menu items found.
            </div>
          ) : (
            visibleProducts.map((item, idx) => (
              <div
                key={item.id}
                draggable
                onDragStart={() => setDraggedId(item.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (draggedId && draggedId !== item.id) {
                    swapIds(draggedId, item.id);
                  }
                  setDraggedId(null);
                }}
                onDragEnd={() => setDraggedId(null)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  padding: '10px 12px',
                  borderRadius: '12px',
                  border: draggedId === item.id ? '1px dashed var(--primary, #059669)' : '1px solid #E2E8F0',
                  background: draggedId === item.id ? '#F0FDF4' : '#FFFFFF',
                  cursor: 'grab',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
                  <GripVertical size={16} style={{ color: '#94A3B8', flexShrink: 0 }} />
                  <span
                    style={{
                      fontSize: '11px',
                      fontWeight: 700,
                      color: '#64748B',
                      width: '24px',
                      textAlign: 'center',
                      flexShrink: 0,
                    }}
                  >
                    #{idx + 1}
                  </span>
                  <div
                    style={{
                      width: '34px',
                      height: '34px',
                      borderRadius: '8px',
                      background: '#F1F5F9',
                      overflow: 'hidden',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {item.image_url ? (
                      <img
                        src={item.image_url}
                        alt={item.name}
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    ) : (
                      <Utensils size={14} style={{ color: '#94A3B8' }} />
                    )}
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        fontSize: '13.5px',
                        fontWeight: 600,
                        color: '#0F172A',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {item.name}
                    </div>
                    <div style={{ fontSize: '11.5px', color: '#64748B', display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span>{item.category || 'General'}</span>
                      <span>•</span>
                      <span>{formatPrice(item.price)}</span>
                      {item.status !== 'AVAILABLE' && (
                        <span
                          style={{
                            fontSize: '10px',
                            fontWeight: 700,
                            padding: '1px 6px',
                            borderRadius: '4px',
                            background: item.status === 'OUT_OF_STOCK' ? '#FEE2E2' : '#FEF3C7',
                            color: item.status === 'OUT_OF_STOCK' ? '#B91C1C' : '#B45309',
                          }}
                        >
                          {item.status === 'OUT_OF_STOCK' ? 'OUT OF STOCK' : 'LOW STOCK'}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                  <button
                    type="button"
                    onClick={() => handleMoveVisible(idx, 'up')}
                    disabled={idx === 0 || saving}
                    title="Move Up"
                    style={{
                      padding: '6px',
                      borderRadius: '8px',
                      border: '1px solid #E2E8F0',
                      background: idx === 0 ? '#F8FAFC' : '#FFFFFF',
                      color: idx === 0 ? '#CBD5E1' : '#334155',
                      cursor: idx === 0 ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                    }}
                  >
                    <ArrowUp size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMoveVisible(idx, 'down')}
                    disabled={idx === visibleProducts.length - 1 || saving}
                    title="Move Down"
                    style={{
                      padding: '6px',
                      borderRadius: '8px',
                      border: '1px solid #E2E8F0',
                      background: idx === visibleProducts.length - 1 ? '#F8FAFC' : '#FFFFFF',
                      color: idx === visibleProducts.length - 1 ? '#CBD5E1' : '#334155',
                      cursor: idx === visibleProducts.length - 1 ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                    }}
                  >
                    <ArrowDown size={14} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '14px 20px',
            borderTop: '1px solid #F1F5F9',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: '10px',
            background: '#F8FAFC',
          }}
        >
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            style={{
              padding: '8px 16px',
              borderRadius: '10px',
              border: '1px solid #E2E8F0',
              background: '#FFFFFF',
              color: '#475569',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSaveAndClose}
            disabled={saving}
            style={{
              padding: '8px 18px',
              borderRadius: '10px',
              border: 'none',
              background: 'var(--primary, #059669)',
              color: '#FFFFFF',
              fontSize: '13px',
              fontWeight: 600,
              cursor: saving ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              opacity: saving ? 0.7 : 1,
            }}
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
            {saving ? 'Saving...' : 'Save Order'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

