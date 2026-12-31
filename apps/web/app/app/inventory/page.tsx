'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  STOCK_MOVEMENT_TYPES,
  STOCK_MOVEMENT_TYPE_LABELS,
  WASTE_REASONS,
  formatIDR,
} from '@pos/shared';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  KpiCard,
  LoadingState,
  Modal,
  PageHeader,
  Select,
  Table,
  Tabs,
  Td,
  Th,
  Tr,
  useToast,
} from '@pos/ui';
import { useMemo, useState } from 'react';

import { apiFetch, buildQuery, getApiErrorMessage } from '@/lib/api';
import { apiFetchAll } from '@/lib/api-all';
import { formatDateTime, ingredientStatusTone } from '@/lib/format';
import type { IngredientDto, StockMovementDto } from '@/lib/types';

type Tab = 'bahan' | 'log';
type ModalMode = 'restock' | 'adjustment' | 'waste' | 'new' | 'bounds' | null;

interface RestockForm {
  ingredientId: string;
  quantity: string;
  unitId: string;
  purchasePrice: string;
  note: string;
}

interface AdjustmentForm {
  ingredientId: string;
  newPhysicalStock: string;
  reason: string;
}

interface WasteForm {
  ingredientId: string;
  quantity: string;
  reason: string;
  note: string;
}

interface BoundsForm {
  ingredient: IngredientDto | null;
  costPerBaseUnit: string;
  minCostPerBaseUnit: string;
  maxCostPerBaseUnit: string;
}
interface NewIngredientForm {
  name: string;
  baseUnit: string;
  costPerBaseUnit: string;
  minStock: string;
  initialStock: string;
  purchaseUnitName: string;
  purchaseUnitFactor: string;
}

const emptyRestock: RestockForm = {
  ingredientId: '',
  quantity: '',
  unitId: '',
  purchasePrice: '',
  note: 'Stok masuk',
};

const emptyAdjustment: AdjustmentForm = {
  ingredientId: '',
  newPhysicalStock: '',
  reason: '',
};

const emptyWaste: WasteForm = {
  ingredientId: '',
  quantity: '',
  reason: WASTE_REASONS[0],
  note: '',
};

const emptyBounds: BoundsForm = {
  ingredient: null,
  costPerBaseUnit: '',
  minCostPerBaseUnit: '',
  maxCostPerBaseUnit: '',
};

const emptyNewIngredient: NewIngredientForm = {
  name: '',
  baseUnit: 'g',
  costPerBaseUnit: '0',
  minStock: '0',
  initialStock: '0',
  purchaseUnitName: '',
  purchaseUnitFactor: '',
};

export default function InventoryPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [tab, setTab] = useState<Tab>('bahan');
  const [mode, setMode] = useState<ModalMode>(null);
  const [restock, setRestock] = useState<RestockForm>(emptyRestock);
  const [adjustment, setAdjustment] = useState<AdjustmentForm>(emptyAdjustment);
  const [waste, setWaste] = useState<WasteForm>(emptyWaste);
  const [newIngredient, setNewIngredient] = useState<NewIngredientForm>(emptyNewIngredient);
  const [bounds, setBounds] = useState<BoundsForm>(emptyBounds);
  const [logType, setLogType] = useState('');
  const [logIngredient, setLogIngredient] = useState('');

  const ingredientsQuery = useQuery({
    queryKey: ['ingredients', 'inventory'],
    queryFn: () => apiFetchAll<IngredientDto>('/ingredients?limit=100&active=true'),
  });

  const logQueryString = buildQuery({
    limit: 100,
    type: logType || undefined,
    ingredientId: logIngredient || undefined,
  });

  const movementsQuery = useQuery({
    queryKey: ['stock-movements', logQueryString],
    queryFn: () => apiFetch<StockMovementDto[]>(`/stock-movements${logQueryString}`),
    enabled: tab === 'log',
  });

  const ingredients = useMemo(() => ingredientsQuery.data ?? [], [ingredientsQuery.data]);
  const movements = movementsQuery.data ?? [];

  const kpis = useMemo(
    () => ({
      total: ingredients.length,
      low: ingredients.filter((item) => item.status === 'LOW').length,
      out: ingredients.filter((item) => item.status === 'OUT').length,
      reserved: ingredients.filter((item) => item.reservedStock > 0).length,
    }),
    [ingredients],
  );

  function invalidateInventory() {
    void queryClient.invalidateQueries({ queryKey: ['ingredients'] });
    void queryClient.invalidateQueries({ queryKey: ['stock-movements'] });
    void queryClient.invalidateQueries({ queryKey: ['products'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  }

  const restockMutation = useMutation({
    mutationFn: async () =>
      apiFetch<IngredientDto>(`/ingredients/${restock.ingredientId}/restock`, {
        method: 'POST',
        body: {
          quantity: Number(restock.quantity),
          unitId: restock.unitId || undefined,
          purchasePrice: restock.purchasePrice ? Number(restock.purchasePrice) : undefined,
          note: restock.note || 'Stok masuk',
        },
      }),
    onSuccess: () => {
      toast('Stok masuk dicatat.', 'success');
      setMode(null);
      setRestock(emptyRestock);
      invalidateInventory();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const adjustmentMutation = useMutation({
    mutationFn: async () =>
      apiFetch<IngredientDto>(`/ingredients/${adjustment.ingredientId}/adjustment`, {
        method: 'POST',
        body: {
          newPhysicalStock: Number(adjustment.newPhysicalStock),
          reason: adjustment.reason,
        },
      }),
    onSuccess: () => {
      toast('Penyesuaian stok dicatat.', 'success');
      setMode(null);
      setAdjustment(emptyAdjustment);
      invalidateInventory();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const wasteMutation = useMutation({
    mutationFn: async () =>
      apiFetch<IngredientDto>(`/ingredients/${waste.ingredientId}/waste`, {
        method: 'POST',
        body: {
          quantity: Number(waste.quantity),
          reason: waste.reason,
          note: waste.note,
        },
      }),
    onSuccess: () => {
      toast('Waste dicatat.', 'success');
      setMode(null);
      setWaste(emptyWaste);
      invalidateInventory();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const boundsMutation = useMutation({
    mutationFn: () => {
      if (!bounds.ingredient) throw new Error('Bahan tidak ditemukan.');
      return apiFetch<IngredientDto>(`/ingredients/${bounds.ingredient.id}`, {
        method: 'PATCH',
        body: {
          costPerBaseUnit: Number(bounds.costPerBaseUnit) || 0,
          minCostPerBaseUnit:
            bounds.minCostPerBaseUnit.trim() === ''
              ? null
              : Number(bounds.minCostPerBaseUnit),
          maxCostPerBaseUnit:
            bounds.maxCostPerBaseUnit.trim() === ''
              ? null
              : Number(bounds.maxCostPerBaseUnit),
        },
      });
    },
    onSuccess: () => {
      toast('Batas biaya bahan disimpan.', 'success');
      setMode(null);
      setBounds(emptyBounds);
      invalidateInventory();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const createMutation = useMutation({
    mutationFn: async () =>
      apiFetch<IngredientDto>('/ingredients', {
        method: 'POST',
        body: {
          name: newIngredient.name,
          baseUnit: newIngredient.baseUnit,
          costPerBaseUnit: Number(newIngredient.costPerBaseUnit) || 0,
          minStock: Number(newIngredient.minStock) || 0,
          initialStock: Number(newIngredient.initialStock) || 0,
          purchaseUnits:
            newIngredient.purchaseUnitName && Number(newIngredient.purchaseUnitFactor) > 0
              ? [
                  {
                    name: newIngredient.purchaseUnitName,
                    conversionFactor: Number(newIngredient.purchaseUnitFactor),
                  },
                ]
              : [],
        },
      }),
    onSuccess: () => {
      toast('Bahan baru ditambahkan.', 'success');
      setMode(null);
      setNewIngredient(emptyNewIngredient);
      invalidateInventory();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  function openRestock(ingredient?: IngredientDto) {
    const selected = ingredient ?? ingredients[0];
    setRestock({
      ...emptyRestock,
      ingredientId: selected?.id ?? '',
    });
    setMode('restock');
  }

  function openAdjustment(ingredient?: IngredientDto) {
    const selected = ingredient ?? ingredients[0];
    setAdjustment({
      ...emptyAdjustment,
      ingredientId: selected?.id ?? '',
      newPhysicalStock: selected ? String(selected.currentStock) : '',
    });
    setMode('adjustment');
  }

  function openWaste(ingredient?: IngredientDto) {
    const selected = ingredient ?? ingredients[0];
    setWaste({
      ...emptyWaste,
      ingredientId: selected?.id ?? '',
    });
    setMode('waste');
  }

  const restockIngredient = ingredients.find((item) => item.id === restock.ingredientId);

  return (
    <div>
      <PageHeader
        title="Inventory"
        description="Stok bahan, mutasi, restock, penyesuaian, dan waste."
        actions={
          <>
            <Button variant="dark" size="sm" onClick={() => openRestock()}>
              Stok masuk
            </Button>
            <Button size="sm" onClick={() => openAdjustment()}>
              Penyesuaian
            </Button>
            <Button size="sm" onClick={() => openWaste()}>
              Waste
            </Button>
            <Button size="sm" onClick={() => setMode('new')}>
              + Bahan
            </Button>
          </>
        }
      />

      <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard label="Total bahan" value={kpis.total} />
        <KpiCard label="Stok rendah" value={kpis.low} />
        <KpiCard label="Stok habis" value={kpis.out} />
        <KpiCard label="Reservasi aktif" value={`${kpis.reserved} bahan`} />
      </div>

      <Tabs<Tab>
        variant="underline"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'bahan', label: 'Bahan baku' },
          { value: 'log', label: 'Riwayat stok' },
        ]}
      />

      {ingredientsQuery.isLoading && <LoadingState label="Memuat bahan..." />}
      {ingredientsQuery.isError && (
        <ErrorState
          description={getApiErrorMessage(ingredientsQuery.error)}
          action={
            <Button size="sm" onClick={() => void ingredientsQuery.refetch()}>
              Coba lagi
            </Button>
          }
        />
      )}

      {tab === 'bahan' && !ingredientsQuery.isLoading && !ingredientsQuery.isError && (
        <div className="mt-2">
          {ingredients.length === 0 ? (
            <EmptyState title="Belum ada bahan" description="Tambahkan bahan baku pertama." />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Bahan</Th>
                  <Th>Satuan</Th>
                  <Th align="right">Fisik</Th>
                  <Th align="right">Reservasi</Th>
                  <Th align="right">Tersedia</Th>
                  <Th align="right">Minimum</Th>
                  <Th align="right">Harga/satuan</Th>
                  <Th>Status</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {ingredients.map((ingredient) => (
                  <Tr key={ingredient.id}>
                    <Td>
                      <b>{ingredient.name}</b>
                    </Td>
                    <Td>{ingredient.baseUnit}</Td>
                    <Td align="right">{ingredient.currentStock}</Td>
                    <Td align="right">{ingredient.reservedStock}</Td>
                    <Td align="right">
                      <b>{ingredient.available}</b>
                    </Td>
                    <Td align="right">{ingredient.minStock}</Td>
                    <Td align="right">{formatIDR(ingredient.costPerBaseUnit)}</Td>
                    <Td>
                      <Badge tone={ingredientStatusTone(ingredient.status)}>
                        {ingredient.statusLabel}
                      </Badge>
                    </Td>
                    <Td align="right">
                      <div className="flex justify-end gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setBounds({
                              ingredient,
                              costPerBaseUnit: String(ingredient.costPerBaseUnit),
                              minCostPerBaseUnit:
                                ingredient.minCostPerBaseUnit === null
                                  ? ''
                                  : String(ingredient.minCostPerBaseUnit),
                              maxCostPerBaseUnit:
                                ingredient.maxCostPerBaseUnit === null
                                  ? ''
                                  : String(ingredient.maxCostPerBaseUnit),
                            });
                            setMode('bounds');
                          }}
                        >
                          Batas
                        </Button>
                        <Button size="sm" onClick={() => openRestock(ingredient)}>
                          Restock
                        </Button>
                      </div>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </div>
      )}

      {tab === 'log' && (
        <div className="mt-2">
          <div className="mb-2 flex flex-wrap gap-2">
            <Select
              value={logType}
              onChange={(event) => setLogType(event.target.value)}
              className="w-auto"
              aria-label="Filter jenis mutasi"
            >
              <option value="">Semua jenis</option>
              {STOCK_MOVEMENT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {STOCK_MOVEMENT_TYPE_LABELS[type]}
                </option>
              ))}
            </Select>
            <Select
              value={logIngredient}
              onChange={(event) => setLogIngredient(event.target.value)}
              className="w-auto"
              aria-label="Filter bahan"
            >
              <option value="">Semua bahan</option>
              {ingredients.map((ingredient) => (
                <option key={ingredient.id} value={ingredient.id}>
                  {ingredient.name}
                </option>
              ))}
            </Select>
          </div>

          {movementsQuery.isLoading && <LoadingState label="Memuat riwayat stok..." />}
          {movementsQuery.isError && (
            <ErrorState
              description={getApiErrorMessage(movementsQuery.error)}
              action={
                <Button size="sm" onClick={() => void movementsQuery.refetch()}>
                  Coba lagi
                </Button>
              }
            />
          )}
          {!movementsQuery.isLoading && !movementsQuery.isError && movements.length === 0 && (
            <EmptyState title="Belum ada mutasi stok" />
          )}
          {movements.length > 0 && (
            <Table>
              <thead>
                <tr>
                  <Th>Waktu</Th>
                  <Th>Bahan</Th>
                  <Th>Jenis</Th>
                  <Th align="right">Jumlah</Th>
                  <Th>Referensi</Th>
                  <Th>Aktor</Th>
                  <Th>Alasan</Th>
                </tr>
              </thead>
              <tbody>
                {movements.map((movement) => (
                  <Tr key={movement.id}>
                    <Td className="whitespace-nowrap">{formatDateTime(movement.createdAt)}</Td>
                    <Td>{movement.ingredientName}</Td>
                    <Td>
                      {movement.typeLabel}
                      {!movement.isPhysical && (
                        <Badge tone="muted" className="ml-1.5">
                          non-fisik
                        </Badge>
                      )}
                    </Td>
                    <Td align="right">
                      <b>
                        {movement.quantity > 0 ? '+' : ''}
                        {movement.quantity} {movement.baseUnit}
                      </b>
                    </Td>
                    <Td>{movement.reference}</Td>
                    <Td>{movement.actorName}</Td>
                    <Td>{movement.reason}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </div>
      )}

      <Modal
        open={mode === 'restock'}
        onClose={() => setMode(null)}
        title="Stok masuk"
        description="Harga beli wajib diisi; stok masuk otomatis membuat pembelian (utang usaha)."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setMode(null)} className="flex-1">
              Batal
            </Button>
            <Button
              variant="dark"
              className="flex-1"
              onClick={() => restockMutation.mutate()}
              disabled={
                restockMutation.isPending ||
                !restock.ingredientId ||
                !restock.quantity ||
                !(Number(restock.purchasePrice) > 0)
              }
            >
              Simpan
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Field label="Bahan">
            <Select
              value={restock.ingredientId}
              onChange={(event) =>
                setRestock((current) => ({
                  ...current,
                  ingredientId: event.target.value,
                  unitId: '',
                }))
              }
            >
              {ingredients.map((ingredient) => (
                <option key={ingredient.id} value={ingredient.id}>
                  {ingredient.name} ({ingredient.baseUnit})
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Jumlah">
              <Input
                type="number"
                min={0}
                value={restock.quantity}
                onChange={(event) =>
                  setRestock((current) => ({ ...current, quantity: event.target.value }))
                }
              />
            </Field>
            <Field label="Satuan">
              <Select
                value={restock.unitId}
                onChange={(event) =>
                  setRestock((current) => ({ ...current, unitId: event.target.value }))
                }
              >
                <option value="">{restockIngredient?.baseUnit ?? 'satuan dasar'}</option>
                {restockIngredient?.units.map((unit) => (
                  <option key={unit.id} value={unit.id}>
                    {unit.name} ({unit.conversionFactor} {restockIngredient.baseUnit})
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Harga per satuan pembelian (wajib)">
            <Input
              type="number"
              min={0}
              value={restock.purchasePrice}
              onChange={(event) =>
                setRestock((current) => ({ ...current, purchasePrice: event.target.value }))
              }
            />
          </Field>
          <Field label="Catatan">
            <Input
              value={restock.note}
              onChange={(event) =>
                setRestock((current) => ({ ...current, note: event.target.value }))
              }
            />
          </Field>
        </div>
      </Modal>

      <Modal
        open={mode === 'adjustment'}
        onClose={() => setMode(null)}
        title="Penyesuaian stok"
        description="Masukkan hasil hitung fisik. Selisih dicatat sebagai mutasi beralasan."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setMode(null)} className="flex-1">
              Batal
            </Button>
            <Button
              variant="dark"
              className="flex-1"
              onClick={() => adjustmentMutation.mutate()}
              disabled={
                adjustmentMutation.isPending || !adjustment.ingredientId || !adjustment.reason
              }
            >
              Simpan
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Field label="Bahan">
            <Select
              value={adjustment.ingredientId}
              onChange={(event) => {
                const selected = ingredients.find((item) => item.id === event.target.value);
                setAdjustment((current) => ({
                  ...current,
                  ingredientId: event.target.value,
                  newPhysicalStock: selected ? String(selected.currentStock) : '',
                }));
              }}
            >
              {ingredients.map((ingredient) => (
                <option key={ingredient.id} value={ingredient.id}>
                  {ingredient.name} ({ingredient.baseUnit})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Hitungan fisik baru (satuan dasar)">
            <Input
              type="number"
              min={0}
              value={adjustment.newPhysicalStock}
              onChange={(event) =>
                setAdjustment((current) => ({
                  ...current,
                  newPhysicalStock: event.target.value,
                }))
              }
            />
          </Field>
          <Field label="Alasan (wajib)">
            <Input
              value={adjustment.reason}
              onChange={(event) =>
                setAdjustment((current) => ({ ...current, reason: event.target.value }))
              }
              placeholder="Contoh: stok opname"
            />
          </Field>
        </div>
      </Modal>

      <Modal
        open={mode === 'waste'}
        onClose={() => setMode(null)}
        title="Catat waste"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setMode(null)} className="flex-1">
              Batal
            </Button>
            <Button
              variant="danger"
              className="flex-1"
              onClick={() => wasteMutation.mutate()}
              disabled={wasteMutation.isPending || !waste.ingredientId || !waste.quantity}
            >
              Simpan
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Field label="Bahan">
            <Select
              value={waste.ingredientId}
              onChange={(event) =>
                setWaste((current) => ({ ...current, ingredientId: event.target.value }))
              }
            >
              {ingredients.map((ingredient) => (
                <option key={ingredient.id} value={ingredient.id}>
                  {ingredient.name} ({ingredient.baseUnit})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Jumlah (satuan dasar)">
            <Input
              type="number"
              min={0}
              value={waste.quantity}
              onChange={(event) =>
                setWaste((current) => ({ ...current, quantity: event.target.value }))
              }
            />
          </Field>
          <Field label="Alasan (wajib)">
            <Select
              value={waste.reason}
              onChange={(event) =>
                setWaste((current) => ({ ...current, reason: event.target.value }))
              }
            >
              {WASTE_REASONS.map((reason) => (
                <option key={reason} value={reason}>
                  {reason}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Catatan">
            <Input
              value={waste.note}
              onChange={(event) =>
                setWaste((current) => ({ ...current, note: event.target.value }))
              }
            />
          </Field>
        </div>
      </Modal>

      <Modal
        open={mode === 'bounds'}
        onClose={() => setMode(null)}
        title="Batas biaya bahan"
        description={bounds.ingredient ? bounds.ingredient.name : undefined}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setMode(null)} className="flex-1">
              Batal
            </Button>
            <Button
              variant="dark"
              className="flex-1"
              onClick={() => boundsMutation.mutate()}
              disabled={boundsMutation.isPending || !bounds.ingredient}
            >
              Simpan
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Field label="Biaya rata-rata per satuan dasar">
            <Input
              type="number"
              min={0}
              value={bounds.costPerBaseUnit}
              onChange={(event) =>
                setBounds((current) => ({ ...current, costPerBaseUnit: event.target.value }))
              }
            />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Batas bawah (opsional)">
              <Input
                type="number"
                min={0}
                value={bounds.minCostPerBaseUnit}
                onChange={(event) =>
                  setBounds((current) => ({
                    ...current,
                    minCostPerBaseUnit: event.target.value,
                  }))
                }
                placeholder="kosong = tanpa batas"
              />
            </Field>
            <Field label="Batas atas (opsional)">
              <Input
                type="number"
                min={0}
                value={bounds.maxCostPerBaseUnit}
                onChange={(event) =>
                  setBounds((current) => ({
                    ...current,
                    maxCostPerBaseUnit: event.target.value,
                  }))
                }
                placeholder="kosong = tanpa batas"
              />
            </Field>
          </div>
          <p className="text-[10px] text-muted">
            Pembelian di luar batas akan ditolak. Hanya Pemilik/Manajer dengan izin stok yang dapat menyimpan.
          </p>
        </div>
      </Modal>

      <Modal
        open={mode === 'new'}
        onClose={() => setMode(null)}
        title="Bahan baru"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setMode(null)} className="flex-1">
              Batal
            </Button>
            <Button
              variant="dark"
              className="flex-1"
              onClick={() => createMutation.mutate()}
              disabled={createMutation.isPending || !newIngredient.name}
            >
              Simpan
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Field label="Nama bahan">
            <Input
              value={newIngredient.name}
              onChange={(event) =>
                setNewIngredient((current) => ({ ...current, name: event.target.value }))
              }
            />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Satuan dasar">
              <Select
                value={newIngredient.baseUnit}
                onChange={(event) =>
                  setNewIngredient((current) => ({ ...current, baseUnit: event.target.value }))
                }
              >
                <option value="g">g</option>
                <option value="ml">ml</option>
                <option value="pcs">pcs</option>
              </Select>
            </Field>
            <Field label="Harga per satuan dasar">
              <Input
                type="number"
                min={0}
                value={newIngredient.costPerBaseUnit}
                onChange={(event) =>
                  setNewIngredient((current) => ({
                    ...current,
                    costPerBaseUnit: event.target.value,
                  }))
                }
              />
            </Field>
            <Field label="Saldo awal">
              <Input
                type="number"
                min={0}
                value={newIngredient.initialStock}
                onChange={(event) =>
                  setNewIngredient((current) => ({
                    ...current,
                    initialStock: event.target.value,
                  }))
                }
              />
            </Field>
            <Field label="Batas minimum">
              <Input
                type="number"
                min={0}
                value={newIngredient.minStock}
                onChange={(event) =>
                  setNewIngredient((current) => ({
                    ...current,
                    minStock: event.target.value,
                  }))
                }
              />
            </Field>
            <Field label="Satuan beli (opsional)">
              <Input
                value={newIngredient.purchaseUnitName}
                onChange={(event) =>
                  setNewIngredient((current) => ({
                    ...current,
                    purchaseUnitName: event.target.value,
                  }))
                }
                placeholder="kg"
              />
            </Field>
            <Field label="Konversi satuan beli">
              <Input
                type="number"
                min={1}
                value={newIngredient.purchaseUnitFactor}
                onChange={(event) =>
                  setNewIngredient((current) => ({
                    ...current,
                    purchaseUnitFactor: event.target.value,
                  }))
                }
                placeholder="1000"
              />
            </Field>
          </div>
        </div>
      </Modal>
    </div>
  );
}
