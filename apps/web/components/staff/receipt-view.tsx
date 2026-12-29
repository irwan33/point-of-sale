import { formatIDR } from '@pos/shared';

import { formatDateTime } from '@/lib/format';
import { modifierLabels } from '@/lib/modifier-picker';
import type { ReceiptResponse } from '@/lib/types';

export function ReceiptView({ data }: { data: ReceiptResponse }) {
  const { order, store, receipt } = data;
  const showLogo = receipt?.showLogo ?? true;
  const showAddress = receipt?.showAddress ?? true;
  const showPhone = receipt?.showPhone ?? true;

  return (
    <div className="mx-auto w-full max-w-[300px] rounded border border-dashed border-[#bbb] bg-white p-3 font-mono text-[10px] leading-relaxed text-ink">
      <div className="text-center">
        {showLogo && store.logoUrl && (
          <img
            src={store.logoUrl}
            alt=""
            className="mx-auto mb-1 h-8 w-8 rounded-full object-cover"
          />
        )}
        <b className="block text-[11px]">{store.name}</b>
        {showAddress && (
          <>
            <div>{store.address}</div>
            <div>{store.city}</div>
          </>
        )}
        {showPhone && <div>{store.phone}</div>}
        {receipt?.header && <div className="mt-1">{receipt.header}</div>}
      </div>

      <hr className="my-2 border-dashed border-[#bbb]" />

      <div className="flex justify-between gap-2">
        <span>No</span>
        <span>{order.orderNo}</span>
      </div>
      <div className="flex justify-between gap-2">
        <span>Waktu</span>
        <span>{formatDateTime(order.createdAt)}</span>
      </div>
      <div className="flex justify-between gap-2">
        <span>Layanan</span>
        <span>
          {order.typeLabel}
          {order.tableName ? ` · ${order.tableName}` : ''}
        </span>
      </div>

      <hr className="my-2 border-dashed border-[#bbb]" />

      {order.items.map((item) => (
        <div key={item.id}>
          <div className="flex justify-between gap-2">
            <span>
              {item.quantity}× {item.name}
            </span>
            <span>{formatIDR(item.lineTotal)}</span>
          </div>
          {modifierLabels(item.modifiers ?? [], '+ ').map((label) => (
            <div key={label} className="pl-3">
              {label}
            </div>
          ))}
          {item.note && <div className="pl-3">Catatan: {item.note}</div>}
        </div>
      ))}

      <hr className="my-2 border-dashed border-[#bbb]" />

      <div className="flex justify-between gap-2">
        <span>Subtotal</span>
        <span>{formatIDR(order.subtotal)}</span>
      </div>
      {order.discountAmount > 0 && (
        <div className="flex justify-between gap-2">
          <span>Diskon</span>
          <span>− {formatIDR(order.discountAmount)}</span>
        </div>
      )}
      {order.serviceAmount > 0 && (
        <div className="flex justify-between gap-2">
          <span>{order.type === 'ONLINE' ? 'Service fee' : 'Layanan'}</span>
          <span>{formatIDR(order.serviceAmount)}</span>
        </div>
      )}
      {order.taxAmount > 0 && (
        <div className="flex justify-between gap-2">
          <span>Pajak</span>
          <span>{formatIDR(order.taxAmount)}</span>
        </div>
      )}
      {order.shippingAmount > 0 && (
        <div className="flex justify-between gap-2">
          <span>Ongkir</span>
          <span>{formatIDR(order.shippingAmount)}</span>
        </div>
      )}
      {order.roundingAmount !== 0 && (
        <div className="flex justify-between gap-2">
          <span>Pembulatan</span>
          <span>{formatIDR(order.roundingAmount)}</span>
        </div>
      )}
      <div className="mt-1 flex justify-between gap-2 border-t border-dashed border-[#bbb] pt-1 text-[11px] font-bold">
        <span>Total</span>
        <span>{formatIDR(order.total)}</span>
      </div>
      <div className="flex justify-between gap-2">
        <span>Bayar</span>
        <span>
          {order.paymentStatusLabel}
          {order.paymentMethodLabel ? ` · ${order.paymentMethodLabel}` : ''}
        </span>
      </div>

      <hr className="my-2 border-dashed border-[#bbb]" />
      <div className="text-center">{receipt?.footer ?? 'Terima kasih sudah berkunjung'}</div>
    </div>
  );
}
