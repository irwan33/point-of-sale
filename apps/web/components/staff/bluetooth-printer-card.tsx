'use client';

import { Badge, Button, SectionCard, useToast } from '@pos/ui';
import { useCallback, useEffect, useRef, useState } from 'react';

import { getApiErrorMessage } from '@/lib/api';

const STORAGE_KEY = 'pos.bluetoothPrinter';

const PRINTER_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
];

interface SavedPrinter {
  id: string;
  name: string;
}

function readSavedPrinter(): SavedPrinter | null {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return null;
    }

    const parsed = JSON.parse(raw) as Partial<SavedPrinter>;
    if (typeof parsed.id !== 'string' || !parsed.id) {
      return null;
    }

    return {
      id: parsed.id,
      name: typeof parsed.name === 'string' ? parsed.name : 'Printer Bluetooth',
    };
  } catch {
    return null;
  }
}

function isCancelled(error: unknown): boolean {
  return (
    error instanceof DOMException && (error.name === 'NotFoundError' || error.name === 'AbortError')
  );
}

export function BluetoothPrinterCard() {
  const { toast } = useToast();
  const [supported, setSupported] = useState(false);
  const [saved, setSaved] = useState<SavedPrinter | null>(null);
  const [device, setDevice] = useState<BluetoothDevice | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const listenerRef = useRef<{
    device: BluetoothDevice;
    handler: () => void;
  } | null>(null);

  const detachListener = useCallback(() => {
    const current = listenerRef.current;
    if (current) {
      current.device.removeEventListener('gattserverdisconnected', current.handler);
      listenerRef.current = null;
    }
  }, []);

  const attachListener = useCallback(
    (nextDevice: BluetoothDevice) => {
      detachListener();
      const handler = () => {
        setDevice(null);
        setMessage('Printer terputus. Silakan hubungkan ulang.');
        toast('Koneksi printer terputus.', 'error');
      };
      nextDevice.addEventListener('gattserverdisconnected', handler);
      listenerRef.current = { device: nextDevice, handler };
    },
    [detachListener, toast],
  );

  useEffect(() => {
    setSupported(Boolean(navigator.bluetooth));
    setSaved(readSavedPrinter());

    return () => {
      detachListener();
    };
  }, [detachListener]);

  const connectToDevice = useCallback(
    async (nextDevice: BluetoothDevice, remember: boolean) => {
      if (!nextDevice.gatt) {
        throw new Error('Printer tidak mendukung koneksi GATT.');
      }

      const server = await nextDevice.gatt.connect();
      if (!server.connected) {
        throw new Error('Gagal terhubung ke printer.');
      }

      attachListener(nextDevice);
      setDevice(nextDevice);

      if (remember) {
        const nextSaved = {
          id: nextDevice.id,
          name: nextDevice.name || 'Printer Bluetooth',
        };
        setSaved(nextSaved);
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextSaved));
      }
    },
    [attachListener],
  );

  async function pairPrinter() {
    if (!navigator.bluetooth) {
      setMessage('Browser tidak mendukung Web Bluetooth.');
      return;
    }

    setBusy(true);
    setMessage('');

    try {
      const selected = await navigator.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: PRINTER_SERVICES,
      });

      await connectToDevice(selected, true);
      toast('Printer Bluetooth terhubung.', 'success');
    } catch (error) {
      if (isCancelled(error)) {
        setMessage('Pairing dibatalkan.');
      } else {
        const nextMessage = getApiErrorMessage(error);
        setMessage(nextMessage);
        toast(nextMessage, 'error');
      }
    } finally {
      setBusy(false);
    }
  }

  async function reconnectPrinter() {
    if (!saved || !navigator.bluetooth?.getDevices) {
      setMessage('Browser tidak mendukung menghubungkan ulang otomatis.');
      return;
    }

    setBusy(true);
    setMessage('');

    try {
      const devices = await navigator.bluetooth.getDevices();
      const match = devices.find((item) => item.id === saved.id);

      if (!match) {
        setMessage('Printer tersimpan tidak ditemukan. Lakukan pairing ulang.');
        return;
      }

      await connectToDevice(match, false);
      toast('Printer Bluetooth terhubung kembali.', 'success');
    } catch (error) {
      const nextMessage = getApiErrorMessage(error);
      setMessage(nextMessage);
      toast(nextMessage, 'error');
    } finally {
      setBusy(false);
    }
  }

  function disconnectPrinter() {
    const current = device;
    if (current?.gatt?.connected) {
      current.gatt.disconnect();
    }
    detachListener();
    setDevice(null);
    setMessage('Printer diputuskan. Data pairing tetap tersimpan.');
    toast('Printer diputuskan.');
  }

  function forgetPrinter() {
    const current = device;
    if (current?.gatt?.connected) {
      current.gatt.disconnect();
    }
    detachListener();
    setDevice(null);
    setSaved(null);
    setMessage('Printer dilupakan.');
    window.localStorage.removeItem(STORAGE_KEY);
    toast('Data printer dihapus.');
  }

  const connected = Boolean(device?.gatt?.connected);

  return (
    <SectionCard
      className="mt-3"
      title="Printer Bluetooth"
      description="Pairing printer struk melalui Web Bluetooth."
      action={
        <Badge tone={connected ? 'ok' : saved ? 'low' : 'muted'}>
          {connected ? 'Terhubung' : saved ? 'Terdaftar' : 'Belum ada'}
        </Badge>
      }
    >
      {!supported ? (
        <div className="rounded-lg border border-[#f0d6d6] bg-[#fbf3f3] p-3 text-[10px] leading-relaxed text-out">
          Browser ini tidak mendukung Web Bluetooth. Gunakan Chrome, Edge, atau Opera di
          Android/desktop dengan koneksi HTTPS atau localhost.
        </div>
      ) : (
        <>
          <div className="rounded-lg border border-line bg-soft p-3 text-[11px]">
            <b className="block">{device?.name || saved?.name || 'Belum ada printer terpasang'}</b>
            <span className="mt-0.5 block text-[10px] text-muted">
              {device?.id || saved?.id || 'Lakukan pairing untuk menghubungkan printer.'}
            </span>
          </div>

          {message && <p className="mt-2 text-[10px] text-out">{message}</p>}

          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="dark" size="sm" onClick={() => void pairPrinter()} disabled={busy}>
              {saved ? 'Ganti printer' : 'Cari printer'}
            </Button>

            {saved && !connected && navigator.bluetooth?.getDevices && (
              <Button size="sm" onClick={() => void reconnectPrinter()} disabled={busy}>
                Hubungkan ulang
              </Button>
            )}

            {connected && (
              <Button size="sm" variant="danger" onClick={disconnectPrinter}>
                Putuskan
              </Button>
            )}

            {saved && (
              <Button size="sm" variant="ghost" onClick={forgetPrinter}>
                Lupakan
              </Button>
            )}
          </div>

          <p className="mt-3 text-[10px] leading-relaxed text-muted">
            Pairing hanya menyimpan izin dan koneksi GATT printer. Integrasi perintah cetak ESC/POS
            belum termasuk pada tahap ini. Web Bluetooth membutuhkan HTTPS atau localhost.
          </p>
        </>
      )}
    </SectionCard>
  );
}
