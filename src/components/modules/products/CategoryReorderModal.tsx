'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUp, ArrowDown, Layers, ListOrdered, GripVertical, Utensils, X, Plus, Loader2, Check, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { Product } from '@/types';
import { formatPrice } from '@/lib/format';

interface CategoryItem {
  id: string;
  name: string;
  sort_order: number;
}

interface CategoryReorderModalProps {
  isOpen: boolean;
  onClose: () => void;
  slug: string;
  products?: Product[];
  onReordered?: () => void;
}

export function CategoryReorderModal({ isOpen, onClose, slug, products, onReordered }: CategoryReorderModalProps) {
  const [mounted, setMounted] = useState(false);
  const [activeTab, setActiveTab] = useState<'categories' | 'items'>('categories');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [newCatName, setNewCatName] = useState('');
  const [addingCat, setAddingCat] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Menu Items Reorder state
  const [orderedProducts, setOrderedProducts] = useState<Product[]>([]);
  const [itemsDirty, setItemsDirty] = useState(false);
  const [selectedItemCategory, setSelectedItemCategory] = useState<string>('All');
  const [draggedItemId, setDraggedItemId] = useState<string | null>(null);

  const cleanSlug = useMemo(() => {
    let s = (Array.isArray(slug) ? slug[0] : (slug || '')) as string;
    return s.replace(/[\[\]'"]/g, '').trim();
  }, [slug]);

  useEffect(() => {
    setMounted(true);
  }, []);

  const loadCategories = useCallback(async () => {
    if (!cleanSlug) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/categories?slug=${encodeURIComponent(cleanSlug)}`, {
        headers: {
          'x-restaurant-slug': cleanSlug,
          'Authorization': `Bearer ${localStorage.getItem('admin_token') || localStorage.getItem('staff_token') || localStorage.getItem('auth_token') || ''}`,
        },
        cache: 'no-store',
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.data)) {
        setCategories(data.data);
        setIsDirty(false);
      }
    } catch {
      toast.error('Failed to load categories');
    } finally {
      setLoading(false);
    }
  }, [cleanSlug]);

  useEffect(() => {
    if (isOpen) {
      loadCategories();
      setActiveTab('categories');
      if (Array.isArray(products)) {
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
        setSelectedItemCategory('All');
        setItemsDirty(false);
      }
    }
  }, [isOpen, loadCategories, products]);

  const itemCategories = useMemo(() => {
    const cats = Array.from(new Set(orderedProducts.map((p) => p.category || 'General')));
    return ['All', ...cats];
  }, [orderedProducts]);

  const visibleProducts = useMemo(() => {
    if (selectedItemCategory === 'All') return orderedProducts;
    return orderedProducts.filter((p) => (p.category || 'General') === selectedItemCategory);
  }, [orderedProducts, selectedItemCategory]);

  const swapProductIds = (idA: string, idB: string) => {
    const idxA = orderedProducts.findIndex((p) => p.id === idA);
    const idxB = orderedProducts.findIndex((p) => p.id === idB);
    if (idxA === -1 || idxB === -1 || idxA === idxB) return;

    const next = [...orderedProducts];
    const [moved] = next.splice(idxA, 1);
    next.splice(idxB, 0, moved);
    setOrderedProducts(next);
    setItemsDirty(true);
  };

  const handleMoveVisibleProduct = (visibleIdx: number, direction: 'up' | 'down') => {
    const targetIdx = direction === 'up' ? visibleIdx - 1 : visibleIdx + 1;
    if (targetIdx < 0 || targetIdx >= visibleProducts.length) return;
    swapProductIds(visibleProducts[visibleIdx].id, visibleProducts[targetIdx].id);
  };

  // Local reordering without instant API call
  const handleMoveLocal = (index: number, direction: 'up' | 'down') => {
    const swapIdx = direction === 'up' ? index - 1 : index + 1;
    if (swapIdx < 0 || swapIdx >= categories.length) return;

    const newCats = [...categories];
    const temp = newCats[index];
    newCats[index] = newCats[swapIdx];
    newCats[swapIdx] = temp;

    setCategories(newCats);
    setIsDirty(true);
  };

  const handleSaveAndClose = async () => {
    if (!isDirty && !itemsDirty) {
      if (onReordered) onReordered();
      onClose();
      return;
    }

    setSaving(true);
    try {
      const authHeader = `Bearer ${localStorage.getItem('admin_token') || localStorage.getItem('staff_token') || localStorage.getItem('auth_token') || ''}`;

      if (isDirty) {
        const orderedCategoryIds = categories.map((c) => c.id);
        const res = await fetch('/api/categories/reorder', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-restaurant-slug': cleanSlug,
            'Authorization': authHeader,
          },
          body: JSON.stringify({ orderedCategoryIds }),
        });
        const data = await res.json();
        if (!data.success) {
          toast.error(data.error || 'Failed to save category order');
          return;
        }
        if (Array.isArray(data.data)) {
          setCategories(data.data);
        }
        setIsDirty(false);
      }

      if (itemsDirty && orderedProducts.length > 0) {
        const orderedProductIds = orderedProducts.map((p) => p.id);
        const res = await fetch('/api/products/reorder', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-restaurant-slug': cleanSlug,
            'Authorization': authHeader,
          },
          body: JSON.stringify({ orderedProductIds }),
        });
        const data = await res.json();
        if (!data.success) {
          toast.error(data.error || 'Failed to save menu item order');
          return;
        }
        setItemsDirty(false);
      }

      if (onReordered) onReordered();
      toast.success('Order saved');
      onClose();
    } catch {
      toast.error('Error saving order');
    } finally {
      setSaving(false);
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCatName.trim();
    if (!trimmed) return;

    if (categories.some((c) => c.name.toLowerCase() === trimmed.toLowerCase())) {
      toast.error('Category already exists');
      return;
    }

    setAddingCat(true);
    try {
      const res = await fetch(`/api/categories?slug=${encodeURIComponent(cleanSlug)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-restaurant-slug': cleanSlug,
          'Authorization': `Bearer ${localStorage.getItem('admin_token') || localStorage.getItem('staff_token') || localStorage.getItem('auth_token') || ''}`,
        },
        body: JSON.stringify({ name: trimmed }),
      });
      const data = await res.json();
      if (data.success) {
        setNewCatName('');
        await loadCategories();
        if (onReordered) onReordered();
        toast.success(`Category "${trimmed}" added`);
      } else {
        toast.error(data.error || 'Failed to add category');
      }
    } catch {
      toast.error('Error adding category');
    } finally {
      setAddingCat(false);
    }
  };

  const handleDeleteCategory = async (cat: CategoryItem) => {
    if (!window.confirm(`Delete category "${cat.name}"?\n\nAny products currently assigned to this category will be moved to "General".`)) {
      return;
    }

    setDeletingId(cat.id);
    try {
      const res = await fetch(`/api/categories?id=${encodeURIComponent(cat.id)}&slug=${encodeURIComponent(cleanSlug)}`, {
        method: 'DELETE',
        headers: {
          'x-restaurant-slug': cleanSlug,
          'Authorization': `Bearer ${localStorage.getItem('admin_token') || localStorage.getItem('staff_token') || localStorage.getItem('auth_token') || ''}`,
        },
      });
      const data = await res.json();
      if (data.success) {
        toast.success(`Category "${cat.name}" deleted`);
        setCategories((prev) => prev.filter((c) => c.id !== cat.id));
        if (onReordered) onReordered();
      } else {
        toast.error(data.error || 'Failed to delete category');
      }
    } catch {
      toast.error('Error deleting category');
    } finally {
      setDeletingId(null);
    }
  };

  if (!mounted || !isOpen) return null;

  return createPortal(
    <div
      className="modal-backdrop"
      onClick={() => {
        if (onReordered) onReordered();
        onClose();
      }}
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.65)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000000,
        padding: '16px',
      }}
    >
      <div
        className="modal-desktop animate-fade-in"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: '520px',
          width: '100%',
          backgroundColor: '#FFFFFF',
          borderRadius: '12px',
          padding: '24px',
          maxHeight: '85vh',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '16px',
            paddingBottom: '12px',
            borderBottom: '1px solid #E2E8F0',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span
              style={{
                width: '38px',
                height: '38px',
                borderRadius: '8px',
                backgroundColor: 'rgba(15, 23, 42, 0.08)',
                color: 'var(--primary, #0f172a)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Layers size={20} />
            </span>
            <div>
              <h2 style={{ fontSize: '18px', fontWeight: 700, margin: 0, color: '#0F172A' }}>
                {Array.isArray(products) ? 'Reorder Menu' : 'Reorder & Manage Categories'}
              </h2>
              <p style={{ fontSize: '12px', color: '#64748B', margin: 0 }}>
                {Array.isArray(products)
                  ? 'Reorder categories & menu items for Customer Menu and POS'
                  : 'Set display order, add new, or delete categories'}
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              if (onReordered) onReordered();
              onClose();
            }}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: '#94A3B8',
              padding: '6px',
              borderRadius: '6px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Segmented Tab Switcher (Categories | Menu Items) */}
        {Array.isArray(products) && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '6px',
              padding: '4px',
              background: '#F1F5F9',
              borderRadius: '10px',
              marginBottom: '14px',
              flexShrink: 0,
            }}
          >
            <button
              type="button"
              onClick={() => setActiveTab('categories')}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                padding: '7px 10px',
                borderRadius: '8px',
                border: 'none',
                fontSize: '13px',
                fontWeight: 700,
                cursor: 'pointer',
                background: activeTab === 'categories' ? '#FFFFFF' : 'transparent',
                color: activeTab === 'categories' ? '#0F172A' : '#64748B',
                boxShadow: activeTab === 'categories' ? '0 1px 3px rgba(15, 23, 42, 0.08)' : 'none',
              }}
            >
              <Layers size={14} /> Categories
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('items')}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                padding: '7px 10px',
                borderRadius: '8px',
                border: 'none',
                fontSize: '13px',
                fontWeight: 700,
                cursor: 'pointer',
                background: activeTab === 'items' ? '#FFFFFF' : 'transparent',
                color: activeTab === 'items' ? '#0F172A' : '#64748B',
                boxShadow: activeTab === 'items' ? '0 1px 3px rgba(15, 23, 42, 0.08)' : 'none',
              }}
            >
              <ListOrdered size={14} /> Menu Items
            </button>
          </div>
        )}

        {activeTab === 'items' && Array.isArray(products) ? (
          <>
            {itemCategories.length > 2 && (
              <div
                style={{
                  padding: '4px 0 12px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  overflowX: 'auto',
                  flexShrink: 0,
                }}
              >
                {itemCategories.map((cat) => {
                  const active = selectedItemCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedItemCategory(cat)}
                      style={{
                        padding: '5px 12px',
                        borderRadius: '9999px',
                        fontSize: '12px',
                        fontWeight: active ? 700 : 500,
                        whiteSpace: 'nowrap',
                        cursor: 'pointer',
                        border: active ? '1px solid var(--primary, #0f172a)' : '1px solid #E2E8F0',
                        background: active ? 'var(--primary, #0f172a)' : '#FFFFFF',
                        color: active ? '#FFFFFF' : '#475569',
                      }}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            )}

            <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px', paddingRight: '2px' }}>
              {visibleProducts.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '32px', color: '#64748B', fontSize: '13px' }}>
                  No active menu items found.
                </div>
              ) : (
                visibleProducts.map((item, idx) => (
                  <div
                    key={item.id}
                    draggable
                    onDragStart={() => setDraggedItemId(item.id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (draggedItemId && draggedItemId !== item.id) {
                        swapProductIds(draggedItemId, item.id);
                      }
                      setDraggedItemId(null);
                    }}
                    onDragEnd={() => setDraggedItemId(null)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px',
                      padding: '10px 12px',
                      background: draggedItemId === item.id ? '#F0FDF4' : '#F8FAFC',
                      borderRadius: '10px',
                      border: draggedItemId === item.id ? '1px dashed var(--primary, #059669)' : '1px solid #E2E8F0',
                      cursor: 'grab',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
                      <GripVertical size={15} style={{ color: '#94A3B8', flexShrink: 0 }} />
                      <span style={{ fontSize: '11px', fontWeight: 800, color: '#64748B', width: '22px', textAlign: 'center', flexShrink: 0 }}>
                        #{idx + 1}
                      </span>
                      <div
                        style={{
                          width: '32px',
                          height: '32px',
                          borderRadius: '8px',
                          background: '#E2E8F0',
                          overflow: 'hidden',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {item.image_url ? (
                          <img src={item.image_url} alt={item.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                          <Utensils size={13} style={{ color: '#64748B' }} />
                        )}
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: '13.5px', fontWeight: 600, color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {item.name}
                        </div>
                        <div style={{ fontSize: '11.5px', color: '#64748B', display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span>{item.category || 'General'}</span>
                          <span>•</span>
                          <span>{formatPrice(item.price)}</span>
                          {item.status !== 'AVAILABLE' && (
                            <span
                              style={{
                                fontSize: '10px',
                                fontWeight: 700,
                                padding: '1px 5px',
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

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                      <button
                        type="button"
                        onClick={() => handleMoveVisibleProduct(idx, 'up')}
                        disabled={idx === 0 || saving}
                        title="Move Up"
                        style={{
                          width: '30px',
                          height: '30px',
                          borderRadius: '6px',
                          border: '1px solid #CBD5E1',
                          background: idx === 0 ? '#F1F5F9' : '#FFFFFF',
                          color: idx === 0 ? '#94A3B8' : '#0F172A',
                          cursor: idx === 0 ? 'not-allowed' : 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <ArrowUp size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveVisibleProduct(idx, 'down')}
                        disabled={idx === visibleProducts.length - 1 || saving}
                        title="Move Down"
                        style={{
                          width: '30px',
                          height: '30px',
                          borderRadius: '6px',
                          border: '1px solid #CBD5E1',
                          background: idx === visibleProducts.length - 1 ? '#F1F5F9' : '#FFFFFF',
                          color: idx === visibleProducts.length - 1 ? '#94A3B8' : '#0F172A',
                          cursor: idx === visibleProducts.length - 1 ? 'not-allowed' : 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <ArrowDown size={15} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        ) : (
          <>
        {/* Add Category Form */}
        <form onSubmit={handleAddCategory} style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
          <input
            type="text"
            placeholder="Add new category..."
            value={newCatName}
            onChange={(e) => setNewCatName(e.target.value)}
            style={{
              flex: 1,
              height: '38px',
              padding: '0 12px',
              fontSize: '13px',
              borderRadius: '8px',
              border: '1px solid #CBD5E1',
              outline: 'none',
            }}
          />
          <button
            type="submit"
            disabled={addingCat || !newCatName.trim()}
            style={{
              height: '38px',
              padding: '0 14px',
              borderRadius: '8px',
              background: 'var(--primary, #0f172a)',
              color: '#FFFFFF',
              border: 'none',
              fontWeight: 600,
              fontSize: '13px',
              cursor: addingCat || !newCatName.trim() ? 'not-allowed' : 'pointer',
              opacity: addingCat || !newCatName.trim() ? 0.6 : 1,
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            {addingCat ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
            <span>Add</span>
          </button>
        </form>

        {/* Categories List */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            paddingRight: '4px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          {loading ? (
            <div style={{ padding: '40px', textAlign: 'center', color: '#64748B' }}>
              <Loader2 size={24} style={{ margin: '0 auto 8px auto' }} className="animate-spin" />
              <p style={{ fontSize: '13px', margin: 0 }}>Loading categories...</p>
            </div>
          ) : categories.length === 0 ? (
            <div style={{ padding: '40px', textAlign: 'center', color: '#64748B' }}>
              <p style={{ fontSize: '14px', fontWeight: 600, margin: 0 }}>No categories found</p>
              <p style={{ fontSize: '12px', margin: '4px 0 0 0' }}>Add your first category above.</p>
            </div>
          ) : (
            categories.map((cat, index) => {
              const isFirst = index === 0;
              const isLast = index === categories.length - 1;
              const isDeletingThis = deletingId === cat.id;

              return (
                <div
                  key={cat.id || cat.name}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    backgroundColor: '#F8FAFC',
                    border: '1px solid #E2E8F0',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                    <span
                      style={{
                        width: '26px',
                        height: '26px',
                        borderRadius: '50%',
                        backgroundColor: '#E2E8F0',
                        color: '#475569',
                        fontSize: '12px',
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {index + 1}
                    </span>
                    <span style={{ fontSize: '14px', fontWeight: 600, color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {cat.name}
                    </span>
                  </div>

                  {/* Move Up / Down Buttons & Delete Button */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                    <button
                      type="button"
                      onClick={() => handleMoveLocal(index, 'up')}
                      disabled={isFirst || saving || isDeletingThis}
                      title={isFirst ? 'Already at top' : 'Move Up'}
                      style={{
                        width: '32px',
                        height: '32px',
                        borderRadius: '6px',
                        border: '1px solid #CBD5E1',
                        backgroundColor: isFirst ? '#F1F5F9' : '#FFFFFF',
                        color: isFirst ? '#94A3B8' : '#0F172A',
                        cursor: isFirst || saving || isDeletingThis ? 'not-allowed' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        opacity: isFirst ? 0.5 : 1,
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <ArrowUp size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMoveLocal(index, 'down')}
                      disabled={isLast || saving || isDeletingThis}
                      title={isLast ? 'Already at bottom' : 'Move Down'}
                      style={{
                        width: '32px',
                        height: '32px',
                        borderRadius: '6px',
                        border: '1px solid #CBD5E1',
                        backgroundColor: isLast ? '#F1F5F9' : '#FFFFFF',
                        color: isLast ? '#94A3B8' : '#0F172A',
                        cursor: isLast || saving || isDeletingThis ? 'not-allowed' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        opacity: isLast ? 0.5 : 1,
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <ArrowDown size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteCategory(cat)}
                      disabled={saving || isDeletingThis}
                      title={`Delete "${cat.name}" category`}
                      style={{
                        width: '32px',
                        height: '32px',
                        borderRadius: '6px',
                        border: '1px solid #FECACA',
                        backgroundColor: '#FEF2F2',
                        color: '#DC2626',
                        cursor: saving || isDeletingThis ? 'not-allowed' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        opacity: saving || isDeletingThis ? 0.5 : 1,
                        transition: 'all 0.15s ease',
                      }}
                    >
                      {isDeletingThis ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
          </>
        )}

        {/* Footer */}
        <div style={{ marginTop: '16px', paddingTop: '12px', borderTop: '1px solid #E2E8F0', display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
          <button
            type="button"
            onClick={() => {
              if (onReordered) onReordered();
              onClose();
            }}
            disabled={saving}
            style={{
              padding: '8px 16px',
              borderRadius: '8px',
              background: '#F1F5F9',
              color: '#475569',
              border: 'none',
              fontWeight: 600,
              fontSize: '13px',
              cursor: saving ? 'not-allowed' : 'pointer',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSaveAndClose}
            disabled={saving}
            style={{
              padding: '8px 20px',
              borderRadius: '8px',
              background: 'var(--primary, #0f172a)',
              color: '#FFFFFF',
              border: 'none',
              fontWeight: 600,
              fontSize: '13px',
              cursor: saving ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              opacity: saving ? 0.7 : 1,
            }}
          >
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
            <span>{saving ? 'Saving...' : 'Done'}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
