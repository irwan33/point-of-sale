'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PRODUCT_CHANNELS, formatIDR, type FeatureCode, type ProductChannel } from '@pos/shared';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingState,
  Modal,
  PageHeader,
  Select,
  Switch,
  Table,
  Td,
  Th,
  Tr,
  useToast,
} from '@pos/ui';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { apiFetch, apiUploadFile, getApiErrorMessage } from '@/lib/api';
import { apiFetchAll } from '@/lib/api-all';
import { useAuth } from '@/components/providers/auth-provider';
import { CategoryManager } from '@/components/staff/category-manager';
import { FeatureNotice } from '@/components/staff/feature-notice';
import { hasFeature, useEntitlements } from '@/lib/entitlements';
import { productStatusLabel, productStatusTone } from '@/lib/format';
import { productInCategoryId } from '@/lib/product-category';
import type { CategoryDto, IngredientDto, ProductDto } from '@/lib/types';

interface RecipeRow {
  ingredientId: string;
  quantity: string;
}

interface ProductForm {
  name: string;
  description: string;
  categoryId: string;
  extraCategoryIds: string[];
  price: string;
  imageUrl: string;
  costPrice: string;
  stockQty: string;
}

const CHANNEL_FEATURES: Partial<Record<ProductChannel, FeatureCode>> = { QR: 'qr', WEB: 'web' };

const emptyProductForm: ProductForm = {
  name: '',
  description: '',
  categoryId: '',
  extraCategoryIds: [],
  price: '',
  imageUrl: '',
  costPrice: '',
  stockQty: '',
};

const validQty = (value: string) =>
  value !== '' && Number.isInteger(Number(value)) && Number(value) >= 0;

export default function ProductsPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [newOpen, setNewOpen] = useState(false);
  const [view, setView] = useState<'ACTIVE' | 'INACTIVE'>('ACTIVE');
  const [categoryOpen, setCategoryOpen] = useState(false);
  const { staff } = useAuth();
  const [categoryName, setCategoryName] = useState('');
  const [manageOpen, setManageOpen] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [productForm, setProductForm] = useState<ProductForm>(emptyProductForm);
  const [recipeProduct, setRecipeProduct] = useState<ProductDto | null>(null);
  const [recipeTracked, setRecipeTracked] = useState(true);
  const [recipeRows, setRecipeRows] = useState<RecipeRow[]>([]);

  const entitlementsQuery = useEntitlements();
  const hppEnabled = hasFeature(entitlementsQuery.data, 'hpp');
  // Paket tanpa Inventori (BASIC): HPP manual per produk, tanpa resep, bahan, dan modifier.
  const manualHpp = entitlementsQuery.isSuccess && !hasFeature(entitlementsQuery.data, 'inv');
  const canManageModifiers =
    hasFeature(entitlementsQuery.data, 'mod') &&
    Boolean(staff?.permissions.includes('manage_products'));
  const channels = PRODUCT_CHANNELS.filter((channel) => {
    const feature = CHANNEL_FEATURES[channel];
    return !feature || hasFeature(entitlementsQuery.data, feature);
  });
  const [editProduct, setEditProduct] = useState<ProductDto | null>(null);
  const [editForm, setEditForm] = useState<ProductForm>(emptyProductForm);
  const [deleteProduct, setDeleteProduct] = useState<ProductDto | null>(null);
  const [purgeProduct, setPurgeProduct] = useState<ProductDto | null>(null);

  const productsQuery = useQuery({
    queryKey: ['products', 'manage'],
    queryFn: () => apiFetchAll<ProductDto>('/products?limit=100&includeInactive=true'),
  });

  const categoriesQuery = useQuery({
    queryKey: ['categories'],
    queryFn: () => apiFetchAll<CategoryDto>('/categories?limit=100'),
  });

  const ingredientsQuery = useQuery({
    queryKey: ['ingredients', 'products'],
    queryFn: () => apiFetchAll<IngredientDto>('/ingredients?limit=100&active=true'),
    enabled: hasFeature(entitlementsQuery.data, 'inv'),
  });

  // Produk yang dihapus (nonaktif) disembunyikan dari daftar bawaan; filter Nonaktif menampilkannya untuk diaktifkan lagi.
  const allProducts = productsQuery.data ?? [];
  const activeCount = allProducts.filter((product) => product.isActive).length;
  const inactiveCount = allProducts.length - activeCount;
  const viewProducts = allProducts.filter((product) => product.isActive === (view === 'ACTIVE'));
  const categories = categoriesQuery.data ?? [];
  // Chip mengikuti urutan Kelola kategori; bila daftar kategori gagal dimuat, urutan kemunculan di daftar menu.
  const chipCategories = categories.length
    ? categories.map(({ id, name }) => ({ id, name }))
    : Array.from(new Map(allProducts.map((product) => [product.category.id, product.category])).values());
  const activeCategory = chipCategories.find((category) => category.id === categoryFilter) ?? null;
  const countIn = (categoryId: string) => viewProducts.filter((product) => productInCategoryId(product, categoryId)).length;
  const products = activeCategory ? viewProducts.filter((product) => productInCategoryId(product, activeCategory.id)) : viewProducts;
  const canManageCategories = Boolean(staff?.permissions.includes('manage_products'));
  const ingredients = ingredientsQuery.data ?? [];

  function invalidateProducts() {
    void queryClient.invalidateQueries({ queryKey: ['products'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['ingredients'] });
  }

  const toggleChannelMutation = useMutation({
    mutationFn: async (payload: {
      product: ProductDto;
      channel: ProductChannel;
      checked: boolean;
    }) => {
      const channels = PRODUCT_CHANNELS.filter((channel) =>
        channel === payload.channel ? payload.checked : payload.product.publishedChannels[channel],
      );

      return apiFetch<ProductDto>(`/products/${payload.product.id}/channels`, {
        method: 'PATCH',
        body: { channels },
      });
    },
    onSuccess: () => {
      toast('Publikasi produk diperbarui.', 'success');
      invalidateProducts();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const createCategoryMutation = useMutation({
    mutationFn: () =>
      apiFetch<CategoryDto>('/categories', {
        method: 'POST',
        body: { name: categoryName },
      }),
    onSuccess: (category) => {
      toast(`Kategori ${category.name} ditambahkan.`, 'success');
      setProductForm((current) => ({ ...current, categoryId: category.id }));
      setCategoryOpen(false);
      setCategoryName('');
      void queryClient.invalidateQueries({ queryKey: ['categories'] });
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const createMutation = useMutation({
    mutationFn: async () =>
      apiFetch<ProductDto>('/products', {
        method: 'POST',
        body: {
          name: productForm.name,
          description: productForm.description,
          categoryId: productForm.categoryId,
          extraCategoryIds: productForm.extraCategoryIds.filter((id) => id !== productForm.categoryId),
          price: Number(productForm.price),
          imageUrl: productForm.imageUrl,
          isTracked: !manualHpp,
          ...(manualHpp && productForm.costPrice !== ''
            ? { costPrice: Number(productForm.costPrice) }
            : {}),
          ...(manualHpp ? { stockQty: Number(productForm.stockQty) } : {}),
          publishedChannels: [...PRODUCT_CHANNELS],
          recipe: [],
        },
      }),
    onSuccess: (product) => {
      toast(
        manualHpp ? 'Produk baru dibuat.' : 'Produk baru dibuat. Lengkapi resepnya.',
        'success',
      );
      setNewOpen(false);
      setProductForm(emptyProductForm);
      invalidateProducts();
      if (!manualHpp) openRecipe(product);
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const editMutation = useMutation({
    mutationFn: async () =>
      apiFetch<ProductDto>(`/products/${editProduct?.id}`, {
        method: 'PATCH',
        body: {
          name: editForm.name,
          description: editForm.description,
          categoryId: editForm.categoryId,
          extraCategoryIds: editForm.extraCategoryIds.filter((id) => id !== editForm.categoryId),
          price: Number(editForm.price),
          imageUrl: editForm.imageUrl,
          // Paket Inventory: HPP dari resep dan stok dari bahan, jadi HPP manual dan QTY tidak dikirim.
          ...(manualHpp
            ? {
                costPrice: editForm.costPrice === '' ? null : Number(editForm.costPrice),
                stockQty: Number(editForm.stockQty),
              }
            : {}),
        },
      }),
    onSuccess: () => {
      toast(
        manualHpp ? 'Produk disimpan. HPP pesanan lama tidak berubah.' : 'Produk disimpan.',
        'success',
      );
      setEditProduct(null);
      invalidateProducts();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const activateMutation = useMutation({
    mutationFn: async (product: ProductDto) =>
      apiFetch<ProductDto>(`/products/${product.id}`, {
        method: 'PATCH',
        body: { isActive: true },
      }),
    onSuccess: (product) => {
      toast(`Produk ${product.name} diaktifkan.`, 'success');
      invalidateProducts();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const purgeMutation = useMutation({
    mutationFn: async (product: ProductDto) =>
      apiFetch<{ id: string; name: string }>(`/products/${product.id}/permanent`, {
        method: 'DELETE',
      }),
    onSuccess: (product) => {
      toast(`Produk ${product.name} dihapus permanen.`, 'success');
      setPurgeProduct(null);
      invalidateProducts();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const deleteMutation = useMutation({
    mutationFn: async (product: ProductDto) =>
      apiFetch<ProductDto>(`/products/${product.id}`, { method: 'DELETE' }),
    onSuccess: (product) => {
      toast(`Produk ${product.name} dihapus.`, 'success');
      setDeleteProduct(null);
      invalidateProducts();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  function openEdit(product: ProductDto) {
    setEditProduct(product);
    setEditForm({
      name: product.name,
      description: product.description,
      categoryId: product.category.id,
      extraCategoryIds: (product.extraCategories ?? []).map((extra) => extra.id),
      price: String(product.price),
      imageUrl: product.imageUrl,
      costPrice: product.costPrice === null ? '' : String(product.costPrice),
      stockQty: product.stockQty === null ? '' : String(product.stockQty),
    });
  }

  const recipeMutation = useMutation({
    mutationFn: async () => {
      if (!recipeProduct) {
        throw new Error('Produk tidak ditemukan.');
      }

      const items = recipeRows
        .filter((row) => row.ingredientId && Number(row.quantity) > 0)
        .map((row) => ({
          ingredientId: row.ingredientId,
          quantity: Number(row.quantity),
        }));

      return apiFetch<ProductDto>(`/products/${recipeProduct.id}/recipe`, {
        method: 'PUT',
        body: {
          isTracked: recipeTracked,
          items,
        },
      });
    },
    onSuccess: () => {
      toast('Resep produk disimpan.', 'success');
      setRecipeProduct(null);
      setRecipeRows([]);
      invalidateProducts();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  function openNew() {
    const currentCategory = categories.find((category) => category.id === productForm.categoryId);
    setProductForm({
      ...emptyProductForm,
      categoryId: currentCategory?.id ?? categories[0]?.id ?? '',
    });
    setNewOpen(true);
  }

  function openRecipe(product: ProductDto) {
    setRecipeProduct(product);
    setRecipeTracked(product.isTracked);
    setRecipeRows(
      product.recipe.map((item) => ({
        ingredientId: item.ingredientId,
        quantity: String(item.quantity),
      })),
    );
  }

  // "Ubah info" dan "Resep" dari Detail menu membuka dialog yang sama lewat ?edit=<id> atau ?recipe=<id>.
  useEffect(() => {
    if (!productsQuery.isSuccess || !entitlementsQuery.isSuccess) return;
    const params = new URLSearchParams(window.location.search);
    const editId = params.get('edit');
    const target = products.find((product) => product.id === (editId ?? params.get('recipe')));
    if (!target) return;
    if (editId) openEdit(target);
    else if (hppEnabled) openRecipe(target);
    window.history.replaceState(null, '', window.location.pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sekali setelah data siap; openEdit/openRecipe dibuat ulang tiap render
  }, [productsQuery.isSuccess, entitlementsQuery.isSuccess]);

  function updateRecipeRow(index: number, patch: Partial<RecipeRow>) {
    setRecipeRows((current) =>
      current.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)),
    );
  }

  return (
    <div>
      <PageHeader
        title="Produk & HPP"
        description="Harga, HPP, margin, kapasitas, resep, dan publikasi kanal."
        actions={
          <>
            {canManageCategories && (
              <Button size="sm" onClick={() => setManageOpen(true)}>
                Kelola kategori
              </Button>
            )}
            <Button size="sm" onClick={() => setCategoryOpen(true)}>
              + Kategori
            </Button>
            <Button size="sm" variant="dark" onClick={openNew}>
              + Produk
            </Button>
            <Button size="sm" onClick={() => void productsQuery.refetch()}>
              Muat ulang
            </Button>
          </>
        }
      />

      {!hppEnabled && !manualHpp && entitlementsQuery.isSuccess && (
        <FeatureNotice feature="hpp" className="mb-3" />
      )}

      {productsQuery.isLoading && <LoadingState label="Memuat produk..." />}
      {productsQuery.isError && (
        <ErrorState
          description={getApiErrorMessage(productsQuery.error)}
          action={
            <Button size="sm" onClick={() => void productsQuery.refetch()}>
              Coba lagi
            </Button>
          }
        />
      )}

      {productsQuery.isSuccess && (
        <div className="mb-3 flex gap-1.5">
          <Button
            size="sm"
            variant={view === 'ACTIVE' ? 'dark' : undefined}
            aria-pressed={view === 'ACTIVE'}
            onClick={() => setView('ACTIVE')}
          >
            Aktif ({activeCount})
          </Button>
          <Button
            size="sm"
            variant={view === 'INACTIVE' ? 'dark' : undefined}
            aria-pressed={view === 'INACTIVE'}
            onClick={() => setView('INACTIVE')}
          >
            Nonaktif ({inactiveCount})
          </Button>
        </div>
      )}

      {productsQuery.isSuccess && allProducts.length > 0 && (
        <div className="mb-3 flex gap-1.5 overflow-x-auto sm:flex-wrap sm:overflow-visible" aria-label="Kategori">
          <Button
            size="sm"
            className="h-11 shrink-0 sm:h-[30px]"
            variant={activeCategory === null ? 'dark' : undefined}
            aria-pressed={activeCategory === null}
            onClick={() => setCategoryFilter(null)}
          >
            Semua {viewProducts.length}
          </Button>
          {chipCategories
            .filter((category) => countIn(category.id) > 0 || category.id === activeCategory?.id)
            .map((category) => (
              <Button
                key={category.id}
                size="sm"
                className="h-11 shrink-0 sm:h-[30px]"
                variant={activeCategory?.id === category.id ? 'dark' : undefined}
                aria-pressed={activeCategory?.id === category.id}
                onClick={() => setCategoryFilter(category.id)}
              >
                {category.name} {countIn(category.id)}
              </Button>
            ))}
        </div>
      )}

      {!productsQuery.isLoading &&
        !productsQuery.isError &&
        products.length === 0 &&
        activeCategory && (
          <EmptyState
            title={view === 'ACTIVE' ? `Belum ada menu di kategori ${activeCategory.name}` : `Tidak ada menu nonaktif di kategori ${activeCategory.name}`}
            description={view === 'ACTIVE' ? 'Tambahkan menu, atau pilih kategori lain.' : 'Menu yang dinonaktifkan muncul di sini.'}
            action={
              <Button size="sm" onClick={() => setCategoryFilter(null)}>
                Lihat semua kategori
              </Button>
            }
          />
        )}

      {!productsQuery.isLoading &&
        !productsQuery.isError &&
        products.length === 0 &&
        !activeCategory &&
        (view === 'ACTIVE' ? (
          <EmptyState title="Belum ada produk" description="Tambahkan produk pertama." />
        ) : (
          <EmptyState
            title="Tidak ada produk nonaktif"
            description="Produk yang dihapus atau dinonaktifkan muncul di sini."
          />
        ))}

      {products.length > 0 && (
        <Table>
          <thead>
            <tr>
              <Th>Produk</Th>
              <Th align="right">Harga</Th>
              {manualHpp && <Th align="right">QTY</Th>}
              {(hppEnabled || manualHpp) && (
                <Th align="right">{manualHpp ? 'HPP' : 'HPP bahan'}</Th>
              )}
              {(hppEnabled || manualHpp) && <Th align="right">Margin</Th>}
              {hppEnabled && <Th align="right">Kapasitas</Th>}
              {hppEnabled && <Th>Pembatas</Th>}
              {channels.map((channel) => (
                <Th key={channel}>{channel === 'WEB' ? 'Web' : channel}</Th>
              ))}
              <Th>Status</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {products.map((product) => (
              <Tr key={product.id}>
                <Td>
                  {canManageModifiers ? (
                    // Seluruh sel Produk (nama dan kategori) bisa diklik, bukan hanya teks nama.
                    <Link
                      href={`/app/products/${product.id}`}
                      className="group block min-h-[44px] md:min-h-0"
                    >
                      <b className="text-ink underline-offset-2 group-hover:underline">
                        {product.name}
                      </b>
                      <div className="text-[10px] text-muted">
                        {product.category.name}
                        {!product.isTracked && !manualHpp ? ' · tidak dilacak stok' : ''}
                      </div>
                    </Link>
                  ) : (
                    <>
                      <b>{product.name}</b>
                      <div className="text-[10px] text-muted">
                        {product.category.name}
                        {!product.isTracked && !manualHpp ? ' · tidak dilacak stok' : ''}
                      </div>
                    </>
                  )}
                </Td>
                <Td align="right">{formatIDR(product.price)}</Td>
                {manualHpp && <Td align="right">{product.stockQty ?? 0}</Td>}
                {(hppEnabled || manualHpp) && (
                  <Td align="right">
                    {product.hpp === null
                      ? manualHpp
                        ? 'Belum diisi'
                        : '-'
                      : formatIDR(product.hpp)}
                  </Td>
                )}
                {(hppEnabled || manualHpp) && (
                  <Td align="right">
                    {product.marginPercent === null ? '-' : `${product.marginPercent}%`}
                  </Td>
                )}
                {hppEnabled && (
                  <Td align="right">
                    {!product.isTracked
                      ? '∞'
                      : product.stockStatus === 'SETUP'
                        ? '-'
                        : product.capacity}
                  </Td>
                )}
                {hppEnabled && <Td>{product.limitingIngredient?.ingredientName ?? '-'}</Td>}
                {channels.map((channel) => (
                  <Td key={channel}>
                    <Switch
                      checked={product.publishedChannels[channel]}
                      disabled={!product.isActive}
                      aria-label={`Publikasi ${product.name} di ${channel}`}
                      onChange={(event) =>
                        toggleChannelMutation.mutate({
                          product,
                          channel,
                          checked: event.target.checked,
                        })
                      }
                    />
                  </Td>
                ))}
                <Td>
                  {product.isActive ? (
                    <Badge tone={productStatusTone(product.stockStatus)}>
                      {productStatusLabel(product.stockStatus)}
                    </Badge>
                  ) : (
                    <Badge tone="out">Nonaktif</Badge>
                  )}
                  {product.modifiersIncomplete && (
                    <Badge tone="out" className="ml-1">
                      Pilihan menu belum lengkap
                    </Badge>
                  )}
                </Td>
                <Td align="right">
                  <div className="flex justify-end gap-1.5">
                    {product.isActive ? (
                      <>
                        {hppEnabled && (
                          <Button size="sm" onClick={() => openRecipe(product)}>
                            Resep
                          </Button>
                        )}
                        <Button
                          size="sm"
                          onClick={() => openEdit(product)}
                          aria-label={`Edit ${product.name}`}
                        >
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => setDeleteProduct(product)}
                          aria-label={`Nonaktifkan ${product.name}`}
                        >
                          Nonaktifkan
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        onClick={() => activateMutation.mutate(product)}
                        disabled={activateMutation.isPending}
                        aria-label={`Aktifkan ${product.name}`}
                      >
                        Aktifkan
                      </Button>
                    )}
                    <Button
                      size="sm"
                      onClick={() => setPurgeProduct(product)}
                      aria-label={`Hapus permanen ${product.name}`}
                      className="text-out"
                    >
                      Hapus
                    </Button>
                  </div>
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}

      <CategoryManager
        open={manageOpen}
        onClose={() => setManageOpen(false)}
        categories={categories}
        loading={categoriesQuery.isLoading}
        failed={categoriesQuery.isError}
        onReload={() => void categoriesQuery.refetch()}
        products={productsQuery.isSuccess ? allProducts : null}
        onCreate={() => setCategoryOpen(true)}
        onShowProducts={(categoryId, status) => {
          setView(status);
          setCategoryFilter(categoryId);
        }}
      />

      <Modal
        open={categoryOpen}
        onClose={() => setCategoryOpen(false)}
        title="Kategori baru"
        description="Kategori dipakai untuk mengelompokkan produk di katalog POS."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCategoryOpen(false)} className="flex-1">
              Batal
            </Button>
            <Button
              variant="dark"
              className="flex-1"
              onClick={() => createCategoryMutation.mutate()}
              disabled={createCategoryMutation.isPending || categoryName.trim().length === 0}
            >
              {createCategoryMutation.isPending ? 'Menyimpan...' : 'Simpan kategori'}
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Field label="Nama kategori">
            <Input
              value={categoryName}
              onChange={(event) => setCategoryName(event.target.value)}
              placeholder="Contoh: Coffee"
            />
          </Field>
        </div>
      </Modal>

      <Modal
        open={newOpen}
        onClose={() => setNewOpen(false)}
        title="Produk baru"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setNewOpen(false)} className="flex-1">
              Batal
            </Button>
            <Button
              variant="dark"
              className="flex-1"
              onClick={() => createMutation.mutate()}
              disabled={
                createMutation.isPending ||
                !productForm.name ||
                !productForm.categoryId ||
                Number(productForm.price) <= 0 ||
                (manualHpp && !validQty(productForm.stockQty))
              }
            >
              Buat produk
            </Button>
          </>
        }
      >
        <ProductFields
          form={productForm}
          setForm={setProductForm}
          categories={categories}
          manualHpp={manualHpp}
        />
      </Modal>

      <Modal
        open={Boolean(editProduct)}
        onClose={() => setEditProduct(null)}
        title={editProduct ? `Edit ${editProduct.name}` : 'Edit produk'}
        description={
          manualHpp
            ? 'Mengubah HPP tidak mengubah HPP pesanan yang sudah dikonfirmasi.'
            : 'HPP dihitung dari resep; ubah lewat tombol Resep.'
        }
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditProduct(null)} className="flex-1">
              Batal
            </Button>
            <Button
              variant="dark"
              className="flex-1"
              onClick={() => editMutation.mutate()}
              disabled={
                editMutation.isPending ||
                !editForm.name ||
                !editForm.categoryId ||
                Number(editForm.price) <= 0 ||
                (manualHpp &&
                  ((editForm.costPrice !== '' && !(Number(editForm.costPrice) >= 0)) ||
                    !validQty(editForm.stockQty)))
              }
            >
              {editMutation.isPending ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </>
        }
      >
        <ProductFields
          form={editForm}
          setForm={setEditForm}
          categories={categories}
          manualHpp={manualHpp}
        />
      </Modal>

      <Modal
        open={Boolean(purgeProduct)}
        onClose={() => setPurgeProduct(null)}
        title="Hapus menu permanen?"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setPurgeProduct(null)} className="flex-1">
              Batal
            </Button>
            <Button
              variant="dark"
              className="flex-1 text-out"
              onClick={() => purgeProduct && purgeMutation.mutate(purgeProduct)}
              disabled={purgeMutation.isPending}
            >
              {purgeMutation.isPending ? 'Menghapus...' : 'Ya, hapus permanen'}
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-muted">
          Apakah Anda yakin akan menghapus menu {purgeProduct?.name} secara permanen? Menu beserta
          resep dan pengaturan kanalnya hilang dan tidak dapat dibatalkan. Riwayat pesanan dan
          laporan tetap menyimpan nama dan harganya. Kalau hanya ingin menyembunyikan, pakai
          Nonaktifkan.
        </p>
      </Modal>

      <Modal
        open={Boolean(deleteProduct)}
        onClose={() => setDeleteProduct(null)}
        title={deleteProduct ? `Nonaktifkan ${deleteProduct.name}?` : 'Nonaktifkan produk?'}
        description="Produk hilang dari daftar, kasir, QR, dan website. Riwayat pesanan dan laporan tetap menyimpannya. Bisa diaktifkan lagi dari filter Nonaktif."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteProduct(null)} className="flex-1">
              Batal
            </Button>
            <Button
              variant="dark"
              className="flex-1"
              onClick={() => deleteProduct && deleteMutation.mutate(deleteProduct)}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? 'Menonaktifkan...' : 'Nonaktifkan produk'}
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-muted">Tindakan ini tercatat di audit log.</p>
      </Modal>

      <Modal
        open={Boolean(recipeProduct)}
        onClose={() => setRecipeProduct(null)}
        title={recipeProduct?.name}
        description={
          recipeProduct
            ? `Harga ${formatIDR(recipeProduct.price)}${
                recipeProduct.hpp !== null
                  ? ` · HPP ${formatIDR(recipeProduct.hpp)} · margin ${recipeProduct.marginPercent ?? 0}%`
                  : ''
              }`
            : undefined
        }
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRecipeProduct(null)} className="flex-1">
              Batal
            </Button>
            <Button
              variant="dark"
              className="flex-1"
              onClick={() => recipeMutation.mutate()}
              disabled={recipeMutation.isPending}
            >
              Simpan resep
            </Button>
          </>
        }
      >
        {recipeProduct && (
          <div className="space-y-3">
            <div className="flex items-center justify-between rounded-lg border border-line bg-soft p-3">
              <span className="text-[11px]">
                Produk tidak dilacak stok
                <span className="block text-[10px] text-muted">
                  Selalu tersedia, tanpa pemakaian bahan
                </span>
              </span>
              <Switch
                checked={!recipeTracked}
                onChange={(event) => setRecipeTracked(!event.target.checked)}
                aria-label="Produk tidak dilacak stok"
              />
            </div>

            {recipeTracked && (
              <>
                <div className="space-y-2">
                  {recipeRows.map((row, index) => (
                    <div
                      key={`${index}-${row.ingredientId}`}
                      className="grid grid-cols-[1fr_100px_32px] gap-2"
                    >
                      <Select
                        value={row.ingredientId}
                        onChange={(event) =>
                          updateRecipeRow(index, { ingredientId: event.target.value })
                        }
                      >
                        <option value="">Pilih bahan</option>
                        {ingredients.map((ingredient) => (
                          <option key={ingredient.id} value={ingredient.id}>
                            {ingredient.name} ({ingredient.baseUnit})
                          </option>
                        ))}
                      </Select>
                      <Input
                        type="number"
                        min={0}
                        step="any"
                        value={row.quantity}
                        onChange={(event) =>
                          updateRecipeRow(index, { quantity: event.target.value })
                        }
                        placeholder="Qty"
                      />
                      <Button
                        size="icon"
                        variant="danger"
                        aria-label="Hapus bahan"
                        onClick={() =>
                          setRecipeRows((current) =>
                            current.filter((_, rowIndex) => rowIndex !== index),
                          )
                        }
                      >
                        ×
                      </Button>
                    </div>
                  ))}
                </div>
                <Button
                  size="sm"
                  onClick={() =>
                    setRecipeRows((current) => [
                      ...current,
                      { ingredientId: ingredients[0]?.id ?? '', quantity: '' },
                    ])
                  }
                >
                  + Tambah bahan
                </Button>
              </>
            )}

            {recipeProduct.modifiers.length > 0 && (
              <p className="text-[10px] text-muted">
                Tambahan:{' '}
                {recipeProduct.modifiers
                  .map((modifier) => `${modifier.name} (+${formatIDR(modifier.price)})`)
                  .join(', ')}
              </p>
            )}

            <div className="rounded-lg border border-line bg-soft p-3 text-[10px] text-muted">
              Kapasitas: {recipeProduct.capacity === null ? '∞' : recipeProduct.capacity} porsi
              {recipeProduct.limitingIngredient
                ? ` · dibatasi ${recipeProduct.limitingIngredient.ingredientName}`
                : ''}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

function ProductFields({
  form,
  setForm,
  categories,
  manualHpp,
}: {
  form: ProductForm;
  setForm: (update: (current: ProductForm) => ProductForm) => void;
  categories: CategoryDto[];
  manualHpp: boolean;
}) {
  return (
    <div className="space-y-2">
      <Field label="Nama produk">
        <Input
          value={form.name}
          onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
        />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Harga">
          <Input
            type="number"
            min={0}
            value={form.price}
            onChange={(event) => setForm((current) => ({ ...current, price: event.target.value }))}
          />
        </Field>
        <Field label="Kategori">
          <Select
            value={form.categoryId}
            onChange={(event) =>
              setForm((current) => ({
                ...current,
                categoryId: event.target.value,
              }))
            }
          >
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {categories.length > 1 ? (
        <div role="group" aria-labelledby="extra-categories-label">
          <span id="extra-categories-label" className="mb-1 block text-[10px] font-semibold text-muted">
            Masuk juga ke kategori
          </span>
          <div className="flex flex-wrap gap-2">
            {categories
              .filter((category) => category.id !== form.categoryId)
              .map((category) => {
                const on = form.extraCategoryIds.includes(category.id);
                return (
                  <Button
                    key={category.id}
                    type="button"
                    size="sm"
                    variant={on ? 'dark' : undefined}
                    aria-pressed={on}
                    onClick={() =>
                      setForm((current) => ({
                        ...current,
                        extraCategoryIds: on
                          ? current.extraCategoryIds.filter((id) => id !== category.id)
                          : [...current.extraCategoryIds, category.id],
                      }))
                    }
                  >
                    {category.name}
                  </Button>
                );
              })}
          </div>
        </div>
      ) : null}
      <Field label="Deskripsi">
        <Input
          value={form.description}
          onChange={(event) =>
            setForm((current) => ({
              ...current,
              description: event.target.value,
            }))
          }
        />
      </Field>
      <Field label="Gambar (opsional)" hint="JPG, PNG, atau WebP; dikecilkan otomatis">
        <ProductImageInput
          value={form.imageUrl}
          onChange={(imageUrl) => setForm((current) => ({ ...current, imageUrl }))}
        />
      </Field>
      {manualHpp ? (
        <>
          <Field label="HPP per porsi (opsional)" hint="Modal bahan per porsi; dipakai Laba Rugi">
            <Input
              type="number"
              min={0}
              step={1}
              value={form.costPrice}
              onChange={(event) =>
                setForm((current) => ({ ...current, costPrice: event.target.value }))
              }
            />
          </Field>
          <Field
            label="QTY dijual"
            hint="Stok produk; berkurang tiap terjual, kosong atau 0 = habis"
          >
            <Input
              type="number"
              min={0}
              step={1}
              value={form.stockQty}
              aria-label="QTY dijual"
              onChange={(event) =>
                setForm((current) => ({ ...current, stockQty: event.target.value }))
              }
            />
          </Field>
        </>
      ) : (
        <p className="text-[10px] text-muted">
          Produk baru berstatus “Setup belum lengkap” sampai resep diisi.
        </p>
      )}
    </div>
  );
}

/** Sisi terpanjang 1024 px, JPEG 85%: foto kamera ponsel jadi sekitar 100-300 KB, di bawah batas server 2 MB. */
async function shrinkImage(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d');
  if (!context) return file;
  context.fillStyle = '#ffffff'; // PNG transparan tidak menjadi hitam di JPEG
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.85),
  );
  return blob ? new File([blob], 'produk.jpg', { type: 'image/jpeg' }) : file;
}

function ProductImageInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (imageUrl: string) => void;
}) {
  const { toast } = useToast();
  const [uploading, setUploading] = useState(false);

  async function pick(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try {
      const result = await apiUploadFile<{ imageUrl: string }>(
        '/products/images',
        await shrinkImage(file),
      );
      onChange(result.imageUrl);
    } catch (error) {
      toast(getApiErrorMessage(error), 'error');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="flex items-center gap-3">
      {value ? (
        // eslint-disable-next-line @next/next/no-img-element -- gambar tenant dari API sendiri atau URL lama
        <img
          src={value}
          alt="Gambar produk"
          className="h-16 w-16 rounded-lg border border-line object-cover"
        />
      ) : null}
      <label className="cursor-pointer rounded-lg border border-line px-3 py-2 text-sm font-semibold">
        {uploading ? 'Mengunggah...' : value ? 'Ganti gambar' : 'Pilih gambar'}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          disabled={uploading}
          onChange={(event) => {
            void pick(event.target.files?.[0]);
            event.target.value = '';
          }}
        />
      </label>
      {value && !uploading ? (
        <Button type="button" variant="ghost" size="sm" onClick={() => onChange('')}>
          Hapus
        </Button>
      ) : null}
    </div>
  );
}
