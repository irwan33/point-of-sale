export interface InstallmentDraft {
  dueDate: Date;
  principalAmount: number;
  interestAmount: number;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function addMonths(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

export function buildInstallmentSchedule(input: {
  principal: number;
  annualRatePercent: number;
  tenorMonths: number;
  disbursementDate: Date;
  method: 'POKOK_TETAP' | 'ANUITAS';
}): InstallmentDraft[] {
  const tenor = Math.max(1, Math.floor(input.tenorMonths));
  const monthlyRate = input.annualRatePercent / 100 / 12;
  const schedule: InstallmentDraft[] = [];

  if (input.method === 'ANUITAS' && monthlyRate > 0) {
    const payment =
      (input.principal * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -tenor));
    let outstanding = input.principal;

    for (let index = 0; index < tenor; index += 1) {
      const interest = round2(outstanding * monthlyRate);
      let principal =
        index === tenor - 1 ? round2(outstanding) : round2(payment - interest);
      if (principal > outstanding) {
        principal = round2(outstanding);
      }
      schedule.push({
        dueDate: addMonths(input.disbursementDate, index + 1),
        principalAmount: principal,
        interestAmount: interest,
      });
      outstanding = round2(outstanding - principal);
    }

    return schedule;
  }

  const basePrincipal = round2(input.principal / tenor);
  let outstanding = input.principal;

  for (let index = 0; index < tenor; index += 1) {
    const principal =
      index === tenor - 1 ? round2(outstanding) : Math.min(basePrincipal, round2(outstanding));
    const interest = round2(outstanding * monthlyRate);
    schedule.push({
      dueDate: addMonths(input.disbursementDate, index + 1),
      principalAmount: principal,
      interestAmount: interest,
    });
    outstanding = round2(outstanding - principal);
  }

  return schedule;
}
