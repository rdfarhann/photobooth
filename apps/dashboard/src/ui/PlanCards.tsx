import type { Plan } from '@photobooth/contracts';
import type { ReactNode } from 'react';
import { period, rupiah } from '../lib/money';

const unit = (plan: Plan) => `${plan.devices} ${plan.kind === 'booth' ? 'booth' : 'laptop'}`;

export function PlanCards({
  plans,
  children,
}: {
  plans: Plan[];
  children?: (plan: Plan) => ReactNode;
}) {
  return (
    <ul className="plans">
      {plans.map((plan) => (
        <li key={plan.id} className="plan">
          <h3>{plan.name}</h3>
          <p className="price">{rupiah(plan.price)}</p>
          <ul>
            <li>
              Aktif {period(plan)}
              {plan.kind === 'event' && ' sejak event mulai'}
            </li>
            <li>{unit(plan)}</li>
            <li>Sesi tidak dibatasi</li>
            <li>Tanpa tanda sawostudio</li>
            <li>Foto disimpan 30 hari</li>
          </ul>
          {children?.(plan)}
        </li>
      ))}
    </ul>
  );
}
