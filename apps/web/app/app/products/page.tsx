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
import { useState } from 'react';

import { apiFetch, getApiErrorMessage } from '@/lib/api';
import { FeatureNotice } from '@/components/staff/feature-notice';
import { hasFeature, useEntitlements } from '@/lib/entitlements';
import { productStatusTone } from '@/lib/format';
import type { CategoryDto, IngredientDto, ProductDto } from '@/lib/types';

interface RecipeRow {
  ingredientId: string;
  quantity: string;
}

interface ProductForm {
  name: string;
  description: string;
  categoryId: string;
  price: string;
  imageUrl: string;
  costPrice: string;
}

const CHANNEL_FEATURES: Partial<Record<ProductChannel, FeatureCode>> = { QR: 'qr', WEB: 'web' };

const emptyProductForm: ProductForm = {
  name: '',
  description: '',
  categoryId: '',
  price: '',
  imageUrl: '',
  costPrice: '',
};

export default function ProductsPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [newOpen, setNewOpen] = useState(false);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [categoryName, setCategoryName] = useState('');
  const [categorySortOrder, setCategorySortOrder] = useState('0');
  const [productForm, setProductForm] = useState<ProductForm>(emptyProductForm);
  const [recipeProduct, setRecipeProduct] = useState<ProductDto | null>(null);
  const [recipeTracked, setRecipeTracked] = useState(true);
  const [recipeRows, setRecipeRows] = useState<RecipeRow[]>([]);

  const entitlementsQuery = useEntitlements();
  const hppEnabled = hasFeature(entitlementsQuery.data, 'hpp');
  // Paket tanpa Inventori (BASIC): HPP manual per produk, tanpa resep, bahan, dan modifier.
  const manualHpp = entitlementsQuery.isSuccess && !hasFeature(entitlementsQuery.data, 'inv');
  const channels = PRODUCT_CHANNELS.filter((channel) => {
    const feature = CHANNEL_FEATURES[channel];
    return !feature || hasFeature(entitlementsQuery.data, feature);
  });
  const [costProduct, setCostProduct] = useState<ProductDto | null>(null);
  const [costValue, setCostValue] = useState('');

  const productsQuery = useQuery({
    queryKey: ['products', 'manage'],
    queryFn: () => apiFetch<ProductDto[]>('/products?limit=100&includeInactive=true'),
  });

  const categoriesQuery = useQuery({
    queryKey: ['categories'],
    queryFn: () => apiFetch<CategoryDto[]>('/categories?limit=100'),
  });

  const ingredientsQuery = useQuery({
    queryKey: ['ingredients', 'products'],
    queryFn: () => apiFetch<IngredientDto[]>('/ingredients?limit=100&active=true'),
    enabled: hasFeature(entitlementsQuery.data, 'inv'),
  });

  const products = productsQuery.data ?? [];
  const categories = categoriesQuery.data ?? [];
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
        body: {
          name: categoryName,
          sortOrder: Number(categorySortOrder) || 0,
        },
      }),
    onSuccess: (category) => {
      toast(`Kategori ${category.name} ditambahkan.`, 'success');
      setProductForm((current) => ({ ...current, categoryId: category.id }));
      setCategoryOpen(false);
      setCategoryName('');
      setCategorySortOrder('0');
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
          price: Number(productForm.price),
          imageUrl: productForm.imageUrl,
          isTracked: !manualHpp,
          ...(manualHpp && productForm.costPrice !== ''
            ? { costPrice: Number(productForm.costPrice) }
            : {}),
          publishedChannels: [...PRODUCT_CHANNELS],
          recipe: [],
        },
      }),
    onSuccess: (product) => {
      toast(manualHpp ? 'Produk baru dibuat.' : 'Produk baru dibuat. Lengkapi resepnya.', 'success');
      setNewOpen(false);
      setProductForm(emptyProductForm);
      invalidateProducts();
      if (!manualHpp) openRecipe(product);
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const costMutation = useMutation({
    mutationFn: async () =>
      apiFetch<ProductDto>(`/products/${costProduct?.id}`, {
        method: 'PATCH',
        body: { costPrice: costValue === '' ? null : Number(costValue) },
      }),
    onSuccess: () => {
      toast('HPP produk disimpan. Pesanan lama tidak berubah.', 'success');
      setCostProduct(null);
      invalidateProducts();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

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

      {!productsQuery.isLoading && !productsQuery.isError && products.length === 0 && (
        <EmptyState title="Belum ada produk" description="Tambahkan produk pertama." />
      )}

      {products.length > 0 && (
        <Table>
          <thead>
            <tr>
              <Th>Produk</Th>
              <Th align="right">Harga</Th>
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
                  <b>{product.name}</b>
                  <div className="text-[10px] text-muted">
                    {product.category.name}
                    {!product.isTracked && !manualHpp ? ' · tidak dilacak stok' : ''}
                  </div>
                </Td>
                <Td align="right">{formatIDR(product.price)}</Td>
                {(hppEnabled || manualHpp) && (
                  <Td align="right">
                    {product.hpp === null ? (manualHpp ? 'Belum diisi' : '-') : formatIDR(product.hpp)}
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
                  <Badge tone={productStatusTone(product.stockStatus)}>
                    {product.stockStatus === 'AVAILABLE'
                      ? 'Tersedia'
                      : product.stockStatus === 'LOW'
                        ? 'Menipis'
                        : product.stockStatus === 'OUT'
                          ? 'Habis'
                          : 'Setup belum lengkap'}
                  </Badge>
                </Td>
                <Td align="right">
                  {hppEnabled && (
                    <Button size="sm" onClick={() => openRecipe(product)}>
                      Resep
                    </Button>
                  )}
                  {manualHpp && (
                    <Button
                      size="sm"
                      onClick={() => {
                        setCostProduct(product);
                        setCostValue(product.costPrice === null ? '' : String(product.costPrice));
                      }}
                    >
                      HPP
                    </Button>
                  )}
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}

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
          <Field label="Urutan tampil" hint="Angka kecil tampil lebih dulu">
            <Input
              type="number"
              min={0}
              value={categorySortOrder}
              onChange={(event) => setCategorySortOrder(event.target.value)}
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
                Number(productForm.price) <= 0
              }
            >
              Buat produk
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Field label="Nama produk">
            <Input
              value={productForm.name}
              onChange={(event) =>
                setProductForm((current) => ({ ...current, name: event.target.value }))
              }
            />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Harga">
              <Input
                type="number"
                min={0}
                value={productForm.price}
                onChange={(event) =>
                  setProductForm((current) => ({ ...current, price: event.target.value }))
                }
              />
            </Field>
            <Field label="Kategori">
              <Select
                value={productForm.categoryId}
                onChange={(event) =>
                  setProductForm((current) => ({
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
          <Field label="Deskripsi">
            <Input
              value={productForm.description}
              onChange={(event) =>
                setProductForm((current) => ({
                  ...current,
                  description: event.target.value,
                }))
              }
            />
          </Field>
          <Field label="URL gambar (opsional)">
            <Input
              value={productForm.imageUrl}
              onChange={(event) =>
                setProductForm((current) => ({ ...current, imageUrl: event.target.value }))
              }
              placeholder="https://..."
            />
          </Field>
          {manualHpp ? (
            <Field label="HPP per porsi (opsional)" hint="Modal bahan per porsi; dipakai Laba Rugi">
              <Input
                type="number"
                min={0}
                step={1}
                value={productForm.costPrice}
                onChange={(event) =>
                  setProductForm((current) => ({ ...current, costPrice: event.target.value }))
                }
              />
            </Field>
          ) : (
            <p className="text-[10px] text-muted">
              Produk baru berstatus “Setup belum lengkap” sampai resep diisi.
            </p>
          )}
        </div>
      </Modal>

      <Modal
        open={Boolean(costProduct)}
        onClose={() => setCostProduct(null)}
        title={costProduct ? `HPP ${costProduct.name}` : 'HPP'}
        description="Mengubah HPP tidak mengubah HPP pesanan yang sudah dikonfirmasi."
        size="sm"
        footer={
          <Button
            variant="dark"
            onClick={() => costMutation.mutate()}
            disabled={costMutation.isPending || (costValue !== '' && !(Number(costValue) >= 0))}
          >
            Simpan HPP
          </Button>
        }
      >
        <Field label="HPP per porsi (Rupiah)">
          <Input
            type="number"
            min={0}
            step={1}
            value={costValue}
            onChange={(event) => setCostValue(event.target.value)}
          />
        </Field>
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
