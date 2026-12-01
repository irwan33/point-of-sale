export const LOGIN_STEPS = ['Akun', 'Usaha', 'Peran', 'PIN'] as const;
export type LoginStep = (typeof LOGIN_STEPS)[number];

/** Indikator tahapan login pemilik/manajer: Akun (Google atau password) -> Usaha -> Peran -> PIN. */
export function LoginSteps({ current }: { current: LoginStep }) {
  const active = LOGIN_STEPS.indexOf(current);
  return (
    <ol className="mb-5 flex items-center justify-center gap-1.5 text-[10px]" aria-label="Tahapan masuk" data-testid="login-steps">
      {LOGIN_STEPS.map((step, index) => (
        <li key={step} className="flex items-center gap-1.5" aria-current={index === active ? 'step' : undefined}>
          <span
            className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-semibold ${
              index < active ? 'bg-ink text-white' : index === active ? 'bg-action text-white' : 'border border-line text-muted'
            }`}
          >
            {index < active ? '✓' : index + 1}
          </span>
          <span className={index === active ? 'font-semibold text-ink' : 'text-muted'}>{step}</span>
          {index < LOGIN_STEPS.length - 1 && <span className="mx-0.5 text-faint" aria-hidden="true">›</span>}
        </li>
      ))}
    </ol>
  );
}
