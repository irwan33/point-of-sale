'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DAY_LABELS,
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  QR_PAYMENT_MODES,
  QR_PAYMENT_MODE_LABELS,
  ROUNDING_OPTIONS,
  ROUNDING_OPTION_LABELS,
  STAFF_ROLES,
  STAFF_ROLE_LABELS,
  TAX_NAMES,
  formatIDR,
  type PaymentMethod,
  type QrPaymentMode,
  type RoundingOption,
  type StaffRole,
} from '@pos/shared';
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
  Tabs,
  Td,
  Th,
  Tr,
  useToast,
} from '@pos/ui';
import { useEffect, useRef, useState } from 'react';

import { useAuth } from '@/components/providers/auth-provider';
import { BluetoothPrinterCard } from '@/components/staff/bluetooth-printer-card';
import { AccountPasswordCard } from '@/components/staff/account-password-card';
import { AddBusinessCard } from '@/components/staff/add-business-card';
import { ProductCsvCard } from '@/components/staff/product-csv-card';
import { ProductCsvBasicCard } from '@/components/staff/product-csv-basic-card';
import { hasFeature, useEntitlements } from '@/lib/entitlements';
import { apiFetch, getApiErrorMessage } from '@/lib/api';
import { apiFetchAll } from '@/lib/api-all';
import { formatDateTime, initials } from '@/lib/format';
import type {
  AuditLogDto,
  CategoryDto,
  Holiday,
  IngredientDto,
  OrderSummaryDto,
  ProductDto,
  StaffDto,
  StoreDto,
  StoreHour,
} from '@/lib/types';

type SettingsTab = 'profil' | 'jam' | 'pesanan' | 'bayar' | 'struk' | 'staf' | 'data' | 'akun';

interface ProfileDraft {
  name: string;
  tagline: string;
  address: string;
  city: string;
  phone: string;
  email: string;
  slug: string;
  timezone: string;
}

interface SettingsDraft {
  taxName: string;
  taxRate: string;
  serviceRate: string;
  rounding: number;
  reservationMinutes: string;
  qrPaymentMode: QrPaymentMode;
  autoConfirmQr: boolean;
  maxPendingPerTable: string;
  etaStepMinutes: string;
  showEta: boolean;
  soundOnNewOrder: boolean;
  webEnabled: boolean;
  qrEnabled: boolean;
  hoursEnabled: boolean;
  paymentMethods: Record<PaymentMethod, boolean>;
}

interface ReceiptDraft {
  header: string;
  footer: string;
  showLogo: boolean;
  showAddress: boolean;
  showPhone: boolean;
  paperWidth: string;
}

const emptyProfile: ProfileDraft = {
  name: '',
  tagline: '',
  address: '',
  city: '',
  phone: '',
  email: '',
  slug: '',
  timezone: 'WIB',
};

const emptySettings: SettingsDraft = {
  taxName: 'Pajak',
  taxRate: '0',
  serviceRate: '0',
  rounding: 0,
  reservationMinutes: '2',
  qrPaymentMode: 'BOTH',
  autoConfirmQr: false,
  maxPendingPerTable: '3',
  etaStepMinutes: '2',
  showEta: true,
  soundOnNewOrder: false,
  webEnabled: true,
  qrEnabled: true,
  hoursEnabled: false,
  paymentMethods: {
    CASH: true,
    QRIS: true,
    CARD: true,
    UNPAID: true,
    COMPLIMENT: false,
  },
};

const emptyReceipt: ReceiptDraft = {
  header: '',
  footer: '',
  showLogo: true,
  showAddress: true,
  showPhone: true,
  paperWidth: '80',
};

const emptyHours: StoreHour[] = DAY_LABELS.map((_, index) => ({
  dayOfWeek: index,
  isOpen: true,
  openTime: '08:00',
  closeTime: '22:00',
}));

/** Foto QRIS: tidak dipotong, sisi terpanjang 900 px, PNG agar kotak QR tetap tajam dan bisa dipindai. */
function scaleQrisImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file.'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('File gambar tidak valid.'));
      image.onload = () => {
        const scale = Math.min(1, 900 / Math.max(image.width, image.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const context = canvas.getContext('2d');
        if (!context) {
          reject(new Error('Canvas tidak tersedia.'));
          return;
        }
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/png'));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function resizeImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file.'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('File gambar tidak valid.'));
      image.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = 128;
        canvas.height = 128;
        const context = canvas.getContext('2d');
        if (!context) {
          reject(new Error('Canvas tidak tersedia.'));
          return;
        }

        const size = Math.min(image.width, image.height);
        context.drawImage(
          image,
          (image.width - size) / 2,
          (image.height - size) / 2,
          size,
          size,
          0,
          0,
          128,
          128,
        );
        resolve(canvas.toDataURL('image/png'));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export default function SettingsPage() {
  const { staff } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [tab, setTab] = useState<SettingsTab>('profil');
  const [profile, setProfile] = useState<ProfileDraft>(emptyProfile);
  const [settings, setSettings] = useState<SettingsDraft>(emptySettings);
  const [receipt, setReceipt] = useState<ReceiptDraft>(emptyReceipt);
  const [receiptStore, setReceiptStore] = useState({ name: '', address: '' });
  const initializedStoreRef = useRef<string | null>(null);
  const [hours, setHours] = useState<StoreHour[]>(emptyHours);
  const [holidayForm, setHolidayForm] = useState({ date: '', note: '' });
  const [staffForm, setStaffForm] = useState<{
    name: string;
    role: StaffRole;
    pin: string;
    email: string;
  }>({
    name: '',
    role: 'CASHIER',
    pin: '',
    email: '',
  });
  // Akun MANAGER dengan email hanya dibuat OWNER; manajer mengatur password lewat kode di /lupa-password.
  const staffEmailAllowed = staff?.role === 'OWNER';
  const [pinStaff, setPinStaff] = useState<StaffDto | null>(null);
  const [emailStaff, setEmailStaff] = useState<StaffDto | null>(null);
  const [loginEmail, setLoginEmail] = useState('');
  const [newPin, setNewPin] = useState('');

  const storeQuery = useQuery({
    queryKey: ['store'],
    queryFn: () => apiFetch<StoreDto>('/store'),
  });

  const canManageStaff = staff?.role === 'OWNER';

  const staffQuery = useQuery({
    queryKey: ['staff'],
    queryFn: () => apiFetchAll<StaffDto>('/staff?limit=100'),
    enabled: canManageStaff,
  });

  // Jejak audit, ekspor lengkap, dan impor produk+resep tidak ada di BASIC; endpoint-nya tidak dipanggil.
  const entitlements = useEntitlements().data;
  const auditEnabled = hasFeature(entitlements, 'audit');
  const backupEnabled = hasFeature(entitlements, 'backup');
  const inventoryEnabled = hasFeature(entitlements, 'inv');
  const canManageProducts = Boolean(staff?.permissions.includes('manage_products'));

  const auditQuery = useQuery({
    queryKey: ['audit'],
    queryFn: () => apiFetch<AuditLogDto[]>('/audit-logs?limit=50'),
    enabled: tab === 'data' && auditEnabled,
  });

  const store = storeQuery.data;

  useEffect(() => {
    if (!store) {
      return;
    }

    if (initializedStoreRef.current === store.id) {
      return;
    }

    initializedStoreRef.current = store.id;

    setProfile({
      name: store.name,
      tagline: store.tagline,
      address: store.address,
      city: store.city,
      phone: store.phone,
      email: store.email,
      slug: store.slug,
      timezone: store.timezone,
    });
    setSettings({
      taxName: store.settings.taxName,
      taxRate: String(store.settings.taxRate),
      serviceRate: String(store.settings.serviceRate),
      rounding: store.settings.rounding,
      reservationMinutes: String(store.settings.reservationMinutes),
      qrPaymentMode: store.settings.qrPaymentMode,
      autoConfirmQr: store.settings.autoConfirmQr,
      maxPendingPerTable: String(store.settings.maxPendingPerTable),
      etaStepMinutes: String(store.settings.etaStepMinutes),
      showEta: store.settings.showEta,
      soundOnNewOrder: store.settings.soundOnNewOrder,
      webEnabled: store.settings.webEnabled,
      qrEnabled: store.settings.qrEnabled,
      hoursEnabled: store.settings.hoursEnabled,
      paymentMethods: store.settings.paymentMethods,
    });
    setReceipt({
      header: store.receipt.header,
      footer: store.receipt.footer,
      showLogo: store.receipt.showLogo,
      showAddress: store.receipt.showAddress,
      showPhone: store.receipt.showPhone,
      paperWidth: store.receipt.paperWidth,
    });
    setReceiptStore({
      name: store.name,
      address: store.address,
    });
    setHours(
      store.hours.length === 7
        ? store.hours
        : DAY_LABELS.map((_, index) => ({
            dayOfWeek: index,
            isOpen: true,
            openTime: '08:00',
            closeTime: '22:00',
          })),
    );
  }, [store]);

  function invalidateStore() {
    void queryClient.invalidateQueries({ queryKey: ['store'] });
    void queryClient.invalidateQueries({ queryKey: ['public-store'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  }

  const profileMutation = useMutation({
    mutationFn: async () =>
      apiFetch<StoreDto>('/store', {
        method: 'PATCH',
        body: {
          name: profile.name,
          tagline: profile.tagline,
          address: profile.address,
          city: profile.city,
          phone: profile.phone,
          email: profile.email,
          slug: profile.slug,
          timezone: profile.timezone,
        },
      }),
    onSuccess: () => {
      toast('Profil toko disimpan.', 'success');
      invalidateStore();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const qrisQuery = useQuery({
    queryKey: ['store', 'qris'],
    queryFn: () => apiFetch<{ imageUrl: string | null }>('/store/qris'),
    enabled: tab === 'bayar',
  });
  const qrisMutation = useMutation({
    mutationFn: (dataUrl: string | null) =>
      dataUrl
        ? apiFetch<{ imageUrl: string | null }>('/store/qris', { method: 'POST', body: { dataUrl } })
        : apiFetch<{ imageUrl: string | null }>('/store/qris', { method: 'DELETE' }),
    onSuccess: (result) => {
      queryClient.setQueryData(['store', 'qris'], result);
      toast(result.imageUrl ? 'Foto QRIS disimpan.' : 'Foto QRIS dihapus.', 'success');
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });
  const logoMutation = useMutation({
    mutationFn: async (dataUrl: string) =>
      apiFetch<StoreDto>('/store/logo', {
        method: 'POST',
        body: { dataUrl },
      }),
    onSuccess: () => {
      toast('Logo toko diperbarui.', 'success');
      invalidateStore();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const logoDeleteMutation = useMutation({
    mutationFn: async () =>
      apiFetch<StoreDto>('/store', {
        method: 'PATCH',
        body: { logoUrl: null },
      }),
    onSuccess: () => {
      toast('Logo toko dihapus.', 'success');
      invalidateStore();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const hoursMutation = useMutation({
    mutationFn: async () =>
      apiFetch<StoreHour[]>('/store/hours', {
        method: 'PUT',
        body: hours.map((hour) => ({
          dayOfWeek: hour.dayOfWeek,
          isOpen: hour.isOpen,
          openTime: hour.openTime,
          closeTime: hour.closeTime,
        })),
      }),
    onSuccess: () => {
      toast('Jam operasional disimpan.', 'success');
      invalidateStore();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const holidayMutation = useMutation({
    mutationFn: async () =>
      apiFetch<Holiday>('/store/holidays', {
        method: 'POST',
        body: holidayForm,
      }),
    onSuccess: () => {
      toast('Hari libur ditambahkan.', 'success');
      setHolidayForm({ date: '', note: '' });
      invalidateStore();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const deleteHolidayMutation = useMutation({
    mutationFn: async (id: string) => apiFetch(`/store/holidays/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast('Hari libur dihapus.', 'success');
      invalidateStore();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const settingsMutation = useMutation({
    mutationFn: async (payload: Partial<SettingsDraft>) =>
      apiFetch<StoreDto['settings']>('/store/settings', {
        method: 'PATCH',
        body: {
          ...(payload.taxName !== undefined ? { taxName: payload.taxName } : {}),
          ...(payload.taxRate !== undefined ? { taxRate: Number(payload.taxRate) } : {}),
          ...(payload.serviceRate !== undefined
            ? { serviceRate: Number(payload.serviceRate) }
            : {}),
          ...(payload.rounding !== undefined ? { rounding: payload.rounding } : {}),
          ...(payload.reservationMinutes !== undefined
            ? { reservationMinutes: Number(payload.reservationMinutes) }
            : {}),
          ...(payload.qrPaymentMode !== undefined ? { qrPaymentMode: payload.qrPaymentMode } : {}),
          ...(payload.autoConfirmQr !== undefined ? { autoConfirmQr: payload.autoConfirmQr } : {}),
          ...(payload.maxPendingPerTable !== undefined
            ? { maxPendingPerTable: Number(payload.maxPendingPerTable) }
            : {}),
          ...(payload.etaStepMinutes !== undefined
            ? { etaStepMinutes: Number(payload.etaStepMinutes) }
            : {}),
          ...(payload.showEta !== undefined ? { showEta: payload.showEta } : {}),
          ...(payload.soundOnNewOrder !== undefined
            ? { soundOnNewOrder: payload.soundOnNewOrder }
            : {}),
          ...(payload.webEnabled !== undefined ? { webEnabled: payload.webEnabled } : {}),
          ...(payload.qrEnabled !== undefined ? { qrEnabled: payload.qrEnabled } : {}),
          ...(payload.hoursEnabled !== undefined ? { hoursEnabled: payload.hoursEnabled } : {}),
          ...(payload.paymentMethods !== undefined
            ? { paymentMethods: payload.paymentMethods }
            : {}),
        },
      }),
    onSuccess: () => {
      toast('Pengaturan disimpan.', 'success');
      invalidateStore();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const receiptMutation = useMutation({
    mutationFn: async () => {
      await apiFetch('/store', {
        method: 'PATCH',
        body: {
          name: receiptStore.name,
          address: receiptStore.address,
        },
      });

      return apiFetch('/store/receipt', {
        method: 'PATCH',
        body: receipt,
      });
    },
    onSuccess: () => {
      toast('Pengaturan struk disimpan.', 'success');
      invalidateStore();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const staffCreateMutation = useMutation({
    mutationFn: async () =>
      apiFetch<StaffDto>('/staff', {
        method: 'POST',
        body: {
          name: staffForm.name,
          role: staffForm.role,
          pin: staffForm.pin,
          ...(staffEmailAllowed && staffForm.email.trim()
            ? { email: staffForm.email.trim().toLowerCase() }
            : {}),
        },
      }),
    onSuccess: () => {
      toast('Staf ditambahkan.', 'success');
      setStaffForm({ name: '', role: 'CASHIER', pin: '', email: '' });
      void queryClient.invalidateQueries({ queryKey: ['staff'] });
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const staffEmailMutation = useMutation({
    mutationFn: async () => {
      if (!emailStaff) throw new Error('Staf belum dipilih.');
      return apiFetch<{ linked: boolean }>(`/staff/${emailStaff.id}/email`, {
        method: 'POST',
        body: { email: loginEmail.trim().toLowerCase() },
      });
    },
    onSuccess: () => {
      toast('Email login ditambahkan. Staf mengatur password lewat Lupa password.', 'success');
      setEmailStaff(null);
      setLoginEmail('');
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const staffStatusMutation = useMutation({
    mutationFn: async (member: StaffDto) =>
      apiFetch<StaffDto>(`/staff/${member.id}/status`, {
        method: 'PATCH',
        body: { isActive: !member.isActive },
      }),
    onSuccess: () => {
      toast('Status staf diperbarui.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['staff'] });
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const pinMutation = useMutation({
    mutationFn: async () => {
      if (!pinStaff) {
        throw new Error('Staf tidak ditemukan.');
      }

      return apiFetch<StaffDto>(`/staff/${pinStaff.id}/pin`, {
        method: 'POST',
        body: { pin: newPin },
      });
    },
    onSuccess: () => {
      toast('PIN staf diperbarui.', 'success');
      setPinStaff(null);
      setNewPin('');
      void queryClient.invalidateQueries({ queryKey: ['staff'] });
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const holidayList = store?.holidays ?? [];
  const staffList = staffQuery.data ?? [];

  async function exportData() {
    try {
      const [storeData, products, ingredients, orders, categories] = await Promise.all([
        apiFetch<StoreDto>('/store'),
        apiFetchAll<ProductDto>('/products?limit=100&includeInactive=true'),
        apiFetchAll<IngredientDto>('/ingredients?limit=100'),
        apiFetch<OrderSummaryDto[]>('/orders?limit=100'),
        apiFetchAll<CategoryDto>('/categories?limit=100'),
      ]);

      const payload = JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          store: storeData,
          categories,
          products,
          ingredients,
          orders,
        },
        null,
        2,
      );
      const blob = new Blob([payload], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `kopi-sore-export-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      toast('Data berhasil diekspor.', 'success');
    } catch (error) {
      toast(getApiErrorMessage(error), 'error');
    }
  }

  if (storeQuery.isLoading) {
    return <LoadingState label="Memuat pengaturan..." />;
  }

  if (storeQuery.isError) {
    return (
      <ErrorState
        description={getApiErrorMessage(storeQuery.error)}
        action={
          <Button size="sm" onClick={() => void storeQuery.refetch()}>
            Coba lagi
          </Button>
        }
      />
    );
  }

  if (!store) {
    return <EmptyState title="Pengaturan toko tidak tersedia" />;
  }

  return (
    <div>
      <PageHeader
        title="Pengaturan"
        description="Profil toko, jam operasional, pesanan, pembayaran, struk, staf, dan data."
      />

      <Tabs<SettingsTab>
        variant="chips"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'profil', label: 'Profil toko' },
          { value: 'jam', label: 'Jam operasional' },
          { value: 'pesanan', label: 'Pesanan dan QR' },
          { value: 'bayar', label: 'Pembayaran dan pajak' },
          { value: 'struk', label: 'Struk' },
          { value: 'staf', label: 'Staf dan peran' },
          { value: 'data', label: 'Data dan sistem' },
          { value: 'akun', label: 'Akun saya' },
        ]}
        className="mb-3"
      />

      {tab === 'profil' && (
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="space-y-3">
            <div className="rounded-xl border border-line p-3.5">
              <div className="mb-3 flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-full bg-gradient-to-b from-[#8b7ce8] to-action shadow-lift text-[15px] font-bold text-white">
                  {store.logoUrl ? (
                    <img src={store.logoUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    initials(profile.name || store.name)
                  )}
                </div>
                <div>
                  <b className="text-[12px]">Logo</b>
                  <p className="text-[10px] text-muted">PNG atau JPG, maksimal 1 MB</p>
                </div>
                <label className="ml-auto cursor-pointer rounded-lg border border-line px-2.5 py-1.5 text-[10px] font-semibold">
                  Unggah
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (event) => {
                      const file = event.target.files?.[0];
                      if (!file) {
                        return;
                      }
                      if (file.size > 1_048_576) {
                        toast('Ukuran logo maksimal 1 MB.', 'error');
                        return;
                      }
                      try {
                        const dataUrl = await resizeImage(file);
                        logoMutation.mutate(dataUrl);
                      } catch (error) {
                        toast(getApiErrorMessage(error), 'error');
                      }
                    }}
                  />
                </label>
              </div>
              <div className="grid gap-2">
                <Field label="Nama toko">
                  <Input
                    value={profile.name}
                    maxLength={40}
                    onChange={(event) =>
                      setProfile((current) => ({ ...current, name: event.target.value }))
                    }
                  />
                </Field>
                <Field label="Deskripsi singkat">
                  <Input
                    value={profile.tagline}
                    maxLength={80}
                    onChange={(event) =>
                      setProfile((current) => ({ ...current, tagline: event.target.value }))
                    }
                  />
                </Field>
                <Field label="Alamat">
                  <Input
                    value={profile.address}
                    onChange={(event) =>
                      setProfile((current) => ({ ...current, address: event.target.value }))
                    }
                  />
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Kota">
                    <Input
                      value={profile.city}
                      onChange={(event) =>
                        setProfile((current) => ({ ...current, city: event.target.value }))
                      }
                    />
                  </Field>
                  <Field label="Zona waktu">
                    <Select
                      value={profile.timezone}
                      onChange={(event) =>
                        setProfile((current) => ({
                          ...current,
                          timezone: event.target.value,
                        }))
                      }
                    >
                      {['WIB', 'WITA', 'WIT'].map((zone) => (
                        <option key={zone} value={zone}>
                          {zone}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Telepon">
                    <Input
                      value={profile.phone}
                      onChange={(event) =>
                        setProfile((current) => ({ ...current, phone: event.target.value }))
                      }
                    />
                  </Field>
                  <Field label="Email">
                    <Input
                      value={profile.email}
                      onChange={(event) =>
                        setProfile((current) => ({ ...current, email: event.target.value }))
                      }
                    />
                  </Field>
                </div>
                <Field label="Alamat tautan QR" hint="Contoh: kopisore.id/m/...">
                  <Input
                    value={profile.slug}
                    maxLength={30}
                    onChange={(event) =>
                      setProfile((current) => ({ ...current, slug: event.target.value }))
                    }
                  />
                </Field>
              </div>
              <Button
                variant="dark"
                size="sm"
                className="mt-2"
                onClick={() => profileMutation.mutate()}
                disabled={profileMutation.isPending}
              >
                Simpan profil
              </Button>
            </div>
          </div>

          <div className="space-y-3">
            <div className="rounded-xl border border-line p-3.5">
              <h3 className="mb-2 text-[12px] font-bold">Pratinjau</h3>
              <div className="rounded-lg border border-line bg-soft p-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full bg-gradient-to-b from-[#8b7ce8] to-action shadow-lift text-[12px] font-bold text-white">
                    {store.logoUrl ? (
                      <img src={store.logoUrl} alt="" className="h-full w-full object-cover" />
                    ) : (
                      initials(profile.name || store.name)
                    )}
                  </div>
                  <div>
                    <b className="text-[12px]">{profile.name || store.name}</b>
                    <p className="text-[10px] text-muted">{profile.tagline}</p>
                  </div>
                </div>
                <p className="mt-2 text-[10px] text-muted">
                  {profile.address}, {profile.city} · {profile.phone}
                  <br />
                  {profile.email} · {profile.timezone}
                </p>
              </div>
            </div>
            <div className="rounded-xl border border-line p-3.5">
              <h3 className="mb-2 text-[12px] font-bold">Status hari ini</h3>
              <div className="flex items-center justify-between text-[11px]">
                <span>{store.operatingStatus.isOpen ? 'Toko buka' : 'Toko tutup'}</span>
                <Badge tone={store.operatingStatus.isOpen ? 'ok' : 'out'}>
                  {store.operatingStatus.isOpen
                    ? `Tutup ${store.operatingStatus.todayCloseTime ?? ''}`
                    : `Buka ${store.operatingStatus.nextOpeningText ?? 'segera'}`}
                </Badge>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'jam' && (
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="rounded-xl border border-line p-3.5">
            <h3 className="mb-2 text-[12px] font-bold">Jam operasional</h3>
            <Table>
              <thead>
                <tr>
                  <Th>Hari</Th>
                  <Th>Buka</Th>
                  <Th>Mulai</Th>
                  <Th>Selesai</Th>
                </tr>
              </thead>
              <tbody>
                {hours.map((hour, index) => (
                  <Tr key={hour.dayOfWeek}>
                    <Td>
                      <b>{DAY_LABELS[index]}</b>
                    </Td>
                    <Td>
                      <Switch
                        checked={hour.isOpen}
                        aria-label={`Buka ${DAY_LABELS[index]}`}
                        onChange={(event) =>
                          setHours((current) =>
                            current.map((item, itemIndex) =>
                              itemIndex === index
                                ? { ...item, isOpen: event.target.checked }
                                : item,
                            ),
                          )
                        }
                      />
                    </Td>
                    <Td>
                      <Input
                        type="time"
                        value={hour.openTime}
                        disabled={!hour.isOpen}
                        onChange={(event) =>
                          setHours((current) =>
                            current.map((item, itemIndex) =>
                              itemIndex === index
                                ? { ...item, openTime: event.target.value }
                                : item,
                            ),
                          )
                        }
                      />
                    </Td>
                    <Td>
                      <Input
                        type="time"
                        value={hour.closeTime}
                        disabled={!hour.isOpen}
                        onChange={(event) =>
                          setHours((current) =>
                            current.map((item, itemIndex) =>
                              itemIndex === index
                                ? { ...item, closeTime: event.target.value }
                                : item,
                            ),
                          )
                        }
                      />
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="dark"
                onClick={() => hoursMutation.mutate()}
                disabled={hoursMutation.isPending}
              >
                Simpan jam
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  const monday = hours[0];
                  if (!monday) {
                    return;
                  }
                  setHours((current) =>
                    current.map((hour) => ({
                      ...hour,
                      isOpen: monday.isOpen,
                      openTime: monday.openTime,
                      closeTime: monday.closeTime,
                    })),
                  );
                }}
              >
                Salin jam Senin
              </Button>
            </div>
            <div className="mt-3 border-t border-line pt-3">
              <Switch
                checked={settings.hoursEnabled}
                label="Batasi pesanan pelanggan sesuai jam"
                onChange={(event) => {
                  setSettings((current) => ({
                    ...current,
                    hoursEnabled: event.target.checked,
                  }));
                  settingsMutation.mutate({ hoursEnabled: event.target.checked });
                }}
              />
            </div>
          </div>

          <div className="space-y-3">
            <div className="rounded-xl border border-line p-3.5">
              <h3 className="mb-2 text-[12px] font-bold">Hari libur khusus</h3>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Tanggal">
                  <Input
                    type="date"
                    value={holidayForm.date}
                    onChange={(event) =>
                      setHolidayForm((current) => ({ ...current, date: event.target.value }))
                    }
                  />
                </Field>
                <Field label="Keterangan">
                  <Input
                    value={holidayForm.note}
                    onChange={(event) =>
                      setHolidayForm((current) => ({ ...current, note: event.target.value }))
                    }
                    placeholder="Libur nasional"
                  />
                </Field>
              </div>
              <Button
                size="sm"
                variant="dark"
                className="mt-2"
                onClick={() => holidayMutation.mutate()}
                disabled={holidayMutation.isPending || !holidayForm.date}
              >
                Tambah hari libur
              </Button>
              <div className="mt-3">
                {holidayList.length === 0 ? (
                  <EmptyState title="Belum ada hari libur khusus" />
                ) : (
                  holidayList.map((holiday) => (
                    <div
                      key={holiday.id}
                      className="flex items-center justify-between border-b border-line py-2 last:border-0"
                    >
                      <div>
                        <b className="text-[11px]">{holiday.date}</b>
                        <p className="text-[10px] text-muted">{holiday.note || 'Tutup'}</p>
                      </div>
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => deleteHolidayMutation.mutate(holiday.id)}
                        disabled={deleteHolidayMutation.isPending}
                      >
                        Hapus
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'pesanan' && (
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="space-y-3">
            <div className="rounded-xl border border-line p-3.5">
              <h3 className="mb-2 text-[12px] font-bold">Kanal pemesanan</h3>
              <Switch
                checked={settings.qrEnabled}
                label="QR meja"
                onChange={(event) => {
                  setSettings((current) => ({ ...current, qrEnabled: event.target.checked }));
                  settingsMutation.mutate({ qrEnabled: event.target.checked });
                }}
              />
              <div className="mt-2">
                <Switch
                  checked={settings.webEnabled}
                  label="Website pemesanan"
                  onChange={(event) => {
                    setSettings((current) => ({
                      ...current,
                      webEnabled: event.target.checked,
                    }));
                    settingsMutation.mutate({ webEnabled: event.target.checked });
                  }}
                />
              </div>
            </div>
            <div className="rounded-xl border border-line p-3.5">
              <h3 className="mb-2 text-[12px] font-bold">Konfirmasi dan reservasi stok</h3>
              <Switch
                checked={settings.autoConfirmQr}
                label="Konfirmasi otomatis pesanan QR dan online"
                onChange={(event) => {
                  setSettings((current) => ({
                    ...current,
                    autoConfirmQr: event.target.checked,
                  }));
                  settingsMutation.mutate({ autoConfirmQr: event.target.checked });
                }}
              />
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Field label="Maks. pesanan menunggu per meja">
                  <Input
                    type="number"
                    min={1}
                    max={10}
                    value={settings.maxPendingPerTable}
                    onChange={(event) =>
                      setSettings((current) => ({
                        ...current,
                        maxPendingPerTable: event.target.value,
                      }))
                    }
                    onBlur={() =>
                      settingsMutation.mutate({
                        maxPendingPerTable: settings.maxPendingPerTable,
                      })
                    }
                  />
                </Field>
                <Field label="Batas bayar online (menit)">
                  <Input
                    type="number"
                    min={1}
                    max={60}
                    value={settings.reservationMinutes}
                    onChange={(event) =>
                      setSettings((current) => ({
                        ...current,
                        reservationMinutes: event.target.value,
                      }))
                    }
                    onBlur={() =>
                      settingsMutation.mutate({
                        reservationMinutes: settings.reservationMinutes,
                      })
                    }
                  />
                </Field>
              </div>
              <Field label="Pembayaran pelanggan" className="mt-2">
                <Select
                  value={settings.qrPaymentMode}
                  onChange={(event) => {
                    const value = event.target.value as QrPaymentMode;
                    setSettings((current) => ({ ...current, qrPaymentMode: value }));
                    settingsMutation.mutate({ qrPaymentMode: value });
                  }}
                >
                  {QR_PAYMENT_MODES.map((mode) => (
                    <option key={mode} value={mode}>
                      {QR_PAYMENT_MODE_LABELS[mode]}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          </div>
          <div className="space-y-3">
            <div className="rounded-xl border border-line p-3.5">
              <h3 className="mb-2 text-[12px] font-bold">Pengalaman pelanggan</h3>
              <Switch
                checked={settings.showEta}
                label="Tampilkan perkiraan waktu siap"
                onChange={(event) => {
                  setSettings((current) => ({ ...current, showEta: event.target.checked }));
                  settingsMutation.mutate({ showEta: event.target.checked });
                }}
              />
              <Field label="Tambahan waktu per antrean (menit)" className="mt-2">
                <Input
                  type="number"
                  min={0}
                  max={10}
                  value={settings.etaStepMinutes}
                  onChange={(event) =>
                    setSettings((current) => ({
                      ...current,
                      etaStepMinutes: event.target.value,
                    }))
                  }
                  onBlur={() =>
                    settingsMutation.mutate({
                      etaStepMinutes: settings.etaStepMinutes,
                    })
                  }
                />
              </Field>
            </div>
            <div className="rounded-xl border border-line p-3.5">
              <h3 className="mb-2 text-[12px] font-bold">Notifikasi staf</h3>
              <Switch
                checked={settings.soundOnNewOrder}
                label="Bunyi saat pesanan baru masuk"
                onChange={(event) => {
                  setSettings((current) => ({
                    ...current,
                    soundOnNewOrder: event.target.checked,
                  }));
                  settingsMutation.mutate({ soundOnNewOrder: event.target.checked });
                }}
              />
            </div>
            <div className="rounded-xl border border-line bg-soft p-3.5 text-[10px] leading-relaxed text-muted">
              Stok dicadangkan saat pesanan dibuat dan dikonsumsi satu kali saat pesanan
              dikonfirmasi. Reservasi dilepas bila pesanan ditolak, dibatalkan, atau batas bayar
              habis.
            </div>
          </div>
        </div>
      )}

      {tab === 'bayar' && (
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="rounded-xl border border-line p-3.5">
            <h3 className="mb-2 text-[12px] font-bold">Pajak dan biaya</h3>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Nama pajak">
                <Select
                  value={settings.taxName}
                  onChange={(event) =>
                    setSettings((current) => ({ ...current, taxName: event.target.value }))
                  }
                >
                  {TAX_NAMES.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Tarif pajak (%)">
                <Input
                  type="number"
                  min={0}
                  max={30}
                  value={settings.taxRate}
                  onChange={(event) =>
                    setSettings((current) => ({ ...current, taxRate: event.target.value }))
                  }
                />
              </Field>
              <Field label="Biaya layanan (%)">
                <Input
                  type="number"
                  min={0}
                  max={30}
                  value={settings.serviceRate}
                  onChange={(event) =>
                    setSettings((current) => ({
                      ...current,
                      serviceRate: event.target.value,
                    }))
                  }
                />
              </Field>
              <Field label="Pembulatan total">
                <Select
                  value={String(settings.rounding)}
                  onChange={(event) =>
                    setSettings((current) => ({
                      ...current,
                      rounding: Number(event.target.value) as RoundingOption,
                    }))
                  }
                >
                  {ROUNDING_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {ROUNDING_OPTION_LABELS[option]}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <p className="mt-2 text-[10px] text-muted">
              Urutan: subtotal, diskon, layanan, pajak (dari subtotal ditambah layanan), lalu
              pembulatan.
            </p>
            <Button
              size="sm"
              variant="dark"
              className="mt-2"
              onClick={() =>
                settingsMutation.mutate({
                  taxName: settings.taxName,
                  taxRate: settings.taxRate,
                  serviceRate: settings.serviceRate,
                  rounding: settings.rounding,
                })
              }
              disabled={settingsMutation.isPending}
            >
              Simpan pajak dan biaya
            </Button>
          </div>
          <div className="rounded-xl border border-line p-3.5">
            <h3 className="mb-2 text-[12px] font-bold">Metode pembayaran kasir</h3>
            {PAYMENT_METHODS.map((method) => (
              <div
                key={method}
                className="flex items-center justify-between border-b border-line py-2.5 text-[11px] last:border-0"
              >
                <span>
                  {method === 'UNPAID'
                    ? 'Belum dibayar (bayar nanti)'
                    : PAYMENT_METHOD_LABELS[method]}
                </span>
                <Switch
                  checked={settings.paymentMethods[method]}
                  disabled={method === 'CASH'}
                  onChange={(event) => {
                    const next = {
                      ...settings.paymentMethods,
                      [method]: event.target.checked,
                    };
                    setSettings((current) => ({
                      ...current,
                      paymentMethods: next,
                    }));
                    settingsMutation.mutate({ paymentMethods: next });
                  }}
                  aria-label={`Metode ${PAYMENT_METHOD_LABELS[method]}`}
                />
              </div>
            ))}
            <p className="mt-2 text-[10px] text-muted">
              Tunai selalu aktif. Metode lain dapat dinonaktifkan.
            </p>
          </div>
          <div className="rounded-xl border border-line p-3.5">
            <h3 className="mb-1 text-[12px] font-bold">Foto QRIS</h3>
            <p className="mb-2 text-[10px] text-muted">
              Tampil di layar pembayaran saat kasir memilih QRIS. Kasir tetap memastikan uang masuk sebelum konfirmasi.
            </p>
            {qrisQuery.data?.imageUrl ? (
              <img
                src={qrisQuery.data.imageUrl}
                alt="Foto QRIS toko"
                className="mb-2 max-h-56 w-auto rounded-lg border border-line bg-white object-contain"
              />
            ) : (
              <p className="mb-2 rounded-lg bg-soft px-3 py-4 text-center text-[11px] text-muted">
                Belum ada foto QRIS.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <label className="cursor-pointer rounded-lg border border-line px-2.5 py-1.5 text-[10px] font-semibold">
                {qrisQuery.data?.imageUrl ? 'Ganti foto QRIS' : 'Unggah foto QRIS'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  aria-label="Berkas foto QRIS"
                  className="hidden"
                  onChange={async (event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (!file) return;
                    if (file.size > 5_242_880) {
                      toast('Ukuran foto QRIS maksimal 5 MB.', 'error');
                      return;
                    }
                    try {
                      qrisMutation.mutate(await scaleQrisImage(file));
                    } catch (error) {
                      toast(getApiErrorMessage(error), 'error');
                    }
                  }}
                />
              </label>
              {qrisQuery.data?.imageUrl && (
                <Button type="button" variant="danger" onClick={() => qrisMutation.mutate(null)} disabled={qrisMutation.isPending}>
                  Hapus
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'struk' && (
        <>
          <div className="grid gap-3 lg:grid-cols-2">
            <div className="rounded-xl border border-line p-3.5">
              <h3 className="mb-2 text-[12px] font-bold">Isi struk</h3>

              <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-soft p-3">
                <div className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-full bg-gradient-to-b from-[#8b7ce8] to-action shadow-lift text-[14px] font-bold text-white">
                  {store.logoUrl ? (
                    <img src={store.logoUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    initials(receiptStore.name || store.name)
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <b className="block text-[11px]">Logo struk</b>
                  <p className="text-[10px] text-muted">Tampil di atas nama toko.</p>
                </div>
                <label className="cursor-pointer rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[10px] font-semibold">
                  Unggah
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (event) => {
                      const file = event.target.files?.[0];
                      if (!file) {
                        return;
                      }
                      if (file.size > 1_048_576) {
                        toast('Ukuran logo maksimal 1 MB.', 'error');
                        return;
                      }
                      try {
                        logoMutation.mutate(await resizeImage(file));
                      } catch (error) {
                        toast(getApiErrorMessage(error), 'error');
                      }
                    }}
                  />
                </label>
                {store.logoUrl && (
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => logoDeleteMutation.mutate()}
                    disabled={logoDeleteMutation.isPending}
                  >
                    Hapus
                  </Button>
                )}
              </div>

              <Field label="Nama toko di struk">
                <Input
                  value={receiptStore.name}
                  maxLength={40}
                  onChange={(event) =>
                    setReceiptStore((current) => ({ ...current, name: event.target.value }))
                  }
                />
              </Field>
              <Field label="Alamat di struk" className="mt-2">
                <Input
                  value={receiptStore.address}
                  onChange={(event) =>
                    setReceiptStore((current) => ({
                      ...current,
                      address: event.target.value,
                    }))
                  }
                />
              </Field>
              <p className="mt-1 text-[10px] text-muted">
                Nama dan alamat ini juga dipakai pada profil toko.
              </p>

              <Field label="Teks tambahan di atas" className="mt-2">
                <Input
                  value={receipt.header}
                  onChange={(event) =>
                    setReceipt((current) => ({ ...current, header: event.target.value }))
                  }
                  placeholder="Contoh: Wi-Fi: kopisore123"
                />
              </Field>
              <Field label="Pesan di bawah" className="mt-2">
                <Input
                  value={receipt.footer}
                  onChange={(event) =>
                    setReceipt((current) => ({ ...current, footer: event.target.value }))
                  }
                />
              </Field>
              <div className="mt-2">
                <Switch
                  checked={receipt.showLogo}
                  label="Tampilkan logo"
                  onChange={(event) =>
                    setReceipt((current) => ({ ...current, showLogo: event.target.checked }))
                  }
                />
              </div>
              <div className="mt-2">
                <Switch
                  checked={receipt.showAddress}
                  label="Tampilkan alamat"
                  onChange={(event) =>
                    setReceipt((current) => ({
                      ...current,
                      showAddress: event.target.checked,
                    }))
                  }
                />
              </div>
              <div className="mt-2">
                <Switch
                  checked={receipt.showPhone}
                  label="Tampilkan telepon"
                  onChange={(event) =>
                    setReceipt((current) => ({ ...current, showPhone: event.target.checked }))
                  }
                />
              </div>
              <Field label="Lebar kertas" className="mt-2">
                <Select
                  value={receipt.paperWidth}
                  onChange={(event) =>
                    setReceipt((current) => ({ ...current, paperWidth: event.target.value }))
                  }
                >
                  <option value="58">58 mm</option>
                  <option value="80">80 mm</option>
                </Select>
              </Field>
              <Button
                size="sm"
                variant="dark"
                className="mt-2"
                onClick={() => receiptMutation.mutate()}
                disabled={receiptMutation.isPending}
              >
                Simpan struk
              </Button>
            </div>
            <div className="rounded-xl border border-line p-3.5">
              <h3 className="mb-2 text-[12px] font-bold">Pratinjau struk</h3>
              <div className="mx-auto w-full max-w-[300px] rounded border border-dashed border-[#bbb] bg-white p-3 font-mono text-[10px] leading-relaxed">
                <div className="text-center">
                  {receipt.showLogo && store.logoUrl && (
                    <img
                      src={store.logoUrl}
                      alt=""
                      className="mx-auto mb-1 h-8 w-8 rounded-full object-cover"
                    />
                  )}
                  <b className="text-[11px]">{receiptStore.name || store.name}</b>
                  {receipt.showAddress && (
                    <>
                      <div>{receiptStore.address}</div>
                      <div>{profile.city}</div>
                    </>
                  )}
                  {receipt.showPhone && <div>{profile.phone}</div>}
                  {receipt.header && <div className="mt-1">{receipt.header}</div>}
                </div>
                <hr className="my-2 border-dashed border-[#bbb]" />
                <div className="flex justify-between">
                  <span>Contoh item</span>
                  <span>{formatIDR(28_000)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Total</span>
                  <span>{formatIDR(28_000)}</span>
                </div>
                <hr className="my-2 border-dashed border-[#bbb]" />
                <div className="text-center">{receipt.footer || 'Terima kasih'}</div>
              </div>
            </div>
          </div>
          <BluetoothPrinterCard />
        </>
      )}

      {tab === 'staf' && (
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="rounded-xl border border-line p-3.5">
            <h3 className="mb-2 text-[12px] font-bold">Staf</h3>
            {!canManageStaff ? (
              <EmptyState
                title="Hanya Owner"
                description="Hanya Owner yang dapat mengelola staf."
              />
            ) : staffQuery.isLoading ? (
              <LoadingState label="Memuat staf..." />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Nama</Th>
                    <Th>Peran</Th>
                    <Th>Status</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {staffList.map((member) => (
                    <Tr key={member.id}>
                      <Td>
                        <b>{member.name}</b>
                      </Td>
                      <Td>{member.roleLabel}</Td>
                      <Td>
                        <Badge tone={member.isActive ? 'ok' : 'muted'}>
                          {member.isActive ? 'Aktif' : 'Nonaktif'}
                        </Badge>
                      </Td>
                      <Td align="right">
                        <div className="flex justify-end gap-1.5">
                          <Button
                            size="sm"
                            onClick={() => {
                              setPinStaff(member);
                              setNewPin('');
                            }}
                          >
                            Ubah PIN
                          </Button>
                          {member.role !== 'OWNER' && (
                            <Button
                              size="sm"
                              onClick={() => {
                                setEmailStaff(member);
                                setLoginEmail('');
                              }}
                            >
                              Email login
                            </Button>
                          )}
                          <Button
                            size="sm"
                            onClick={() => staffStatusMutation.mutate(member)}
                            disabled={staffStatusMutation.isPending}
                          >
                            {member.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                          </Button>
                        </div>
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
          </div>

          <div className="space-y-3">
            {canManageStaff && (
              <div className="rounded-xl border border-line p-3.5">
                <h3 className="mb-2 text-[12px] font-bold">Tambah staf</h3>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Nama">
                    <Input
                      value={staffForm.name}
                      onChange={(event) =>
                        setStaffForm((current) => ({ ...current, name: event.target.value }))
                      }
                    />
                  </Field>
                  <Field label="Peran">
                    <Select
                      value={staffForm.role}
                      onChange={(event) =>
                        setStaffForm((current) => ({
                          ...current,
                          role: event.target.value as StaffRole,
                        }))
                      }
                    >
                      {STAFF_ROLES.map((role) => (
                        <option key={role} value={role}>
                          {STAFF_ROLE_LABELS[role]}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="PIN (4 digit)">
                    <Input
                      value={staffForm.pin}
                      maxLength={4}
                      onChange={(event) =>
                        setStaffForm((current) => ({ ...current, pin: event.target.value }))
                      }
                    />
                  </Field>
                  {staffEmailAllowed && (
                    <Field
                      label="Email login (opsional)"
                      hint="Staf mengatur password sendiri lewat kode di halaman Lupa password. Setelah itu tetap memasukkan PIN."
                    >
                      <Input
                        type="email"
                        name="staffEmail"
                        value={staffForm.email}
                        onChange={(event) =>
                          setStaffForm((current) => ({ ...current, email: event.target.value }))
                        }
                      />
                    </Field>
                  )}
                </div>
                <Button
                  size="sm"
                  variant="dark"
                  className="mt-2"
                  onClick={() => staffCreateMutation.mutate()}
                  disabled={
                    staffCreateMutation.isPending ||
                    !staffForm.name ||
                    !/^\d{4}$/.test(staffForm.pin)
                  }
                >
                  Tambah staf
                </Button>
              </div>
            )}
            <div className="rounded-xl border border-line p-3.5">
              <h3 className="mb-2 text-[12px] font-bold">Hak akses per peran</h3>
              {STAFF_ROLES.map((role) => (
                <div
                  key={role}
                  className="border-b border-line py-2 text-[11px] last:border-0"
                >
                  <b>{STAFF_ROLE_LABELS[role]}</b>
                  <p className="mt-0.5 text-[10px] text-muted">
                    {role === 'OWNER'
                      ? 'Semua pengaturan, laporan, dan stok'
                      : role === 'MANAGER'
                        ? 'Stok, resep, publikasi, pembatalan, refund'
                        : role === 'CASHIER'
                          ? 'Membuat order, menerima pembayaran, mengubah status'
                          : 'Mengubah status persiapan'}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'akun' && (
        <div className="space-y-4">
          <AccountPasswordCard />
          <AddBusinessCard />
        </div>
      )}

      {tab === 'data' && (
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="space-y-3">
            {backupEnabled && (
              <div className="rounded-xl border border-line p-3.5">
                <h3 className="mb-2 text-[12px] font-bold">Data</h3>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => void exportData()}>
                    Ekspor data JSON
                  </Button>
                </div>
                <p className="mt-2 text-[10px] text-muted">
                  Ekspor berisi profil, kategori, produk, bahan, dan pesanan terbaru.
                </p>
              </div>
            )}
            {/* Kartu CSV hanya untuk peran ber-manage_products; tunggu paket termuat agar Expert tidak sempat melihat kartu Basic. */}
            {entitlements && canManageProducts && (inventoryEnabled ? <ProductCsvCard /> : <ProductCsvBasicCard />)}
            <div className="rounded-xl border border-line p-3.5 text-[10px] text-muted">
              <p>Data transaksi tersimpan di database.</p>
            </div>
          </div>
          {auditEnabled && (
            <div className="rounded-xl border border-line p-3.5">
              <h3 className="mb-2 text-[12px] font-bold">Audit perubahan</h3>
              {auditQuery.isLoading && <LoadingState label="Memuat audit..." />}
              {auditQuery.isError && (
                <ErrorState description={getApiErrorMessage(auditQuery.error)} />
              )}
              {(auditQuery.data ?? []).length === 0 &&
                !auditQuery.isLoading &&
                !auditQuery.isError && <EmptyState title="Belum ada catatan audit" />}
              {(auditQuery.data ?? []).map((log) => (
                <div key={log.id} className="border-b border-line py-2 last:border-0">
                  <b className="text-[11px]">{log.action}</b>
                  <p className="text-[10px] text-muted">
                    {log.actorName} · {formatDateTime(log.createdAt)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <Modal
        open={Boolean(pinStaff)}
        onClose={() => setPinStaff(null)}
        title={pinStaff ? `Ubah PIN ${pinStaff.name}` : 'Ubah PIN'}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setPinStaff(null)} className="flex-1">
              Batal
            </Button>
            <Button
              variant="dark"
              className="flex-1"
              onClick={() => pinMutation.mutate()}
              disabled={pinMutation.isPending || !/^\d{4}$/.test(newPin)}
            >
              Simpan
            </Button>
          </>
        }
      >
        <Field label="PIN baru (4 digit)">
          <Input
            value={newPin}
            maxLength={4}
            inputMode="numeric"
            onChange={(event) => setNewPin(event.target.value)}
          />
        </Field>
      </Modal>

      <Modal
        open={Boolean(emailStaff)}
        onClose={() => setEmailStaff(null)}
        title={emailStaff ? `Email login ${emailStaff.name}` : 'Email login'}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEmailStaff(null)} className="flex-1">
              Batal
            </Button>
            <Button
              variant="dark"
              className="flex-1"
              onClick={() => staffEmailMutation.mutate()}
              disabled={staffEmailMutation.isPending || !/^\S+@\S+\.\S+$/.test(loginEmail.trim())}
            >
              Simpan
            </Button>
          </>
        }
      >
        <Field
          label="Email staf"
          hint="Staf mengatur password sendiri lewat kode di halaman Lupa password. Setelah itu tetap memasukkan PIN."
        >
          <Input type="email" name="loginEmail" value={loginEmail} onChange={(event) => setLoginEmail(event.target.value)} />
        </Field>
      </Modal>
    </div>
  );
}
