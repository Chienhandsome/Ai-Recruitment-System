'use client';

import { useRouter } from 'next/navigation';
import { ChevronDown } from 'lucide-react';
import { startTransition, useOptimistic } from 'react';

export function ApplicationStageFilter({
  selectedHref,
  options,
}: {
  selectedHref: string;
  options: { href: string; label: string }[];
}) {
  const router = useRouter();
  const [value, setValue] = useOptimistic(selectedHref);

  return (
    <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-2 sm:w-auto">
      <label htmlFor="application-stage-filter" className="text-sm font-medium text-slate-700">
        Trạng thái hồ sơ
      </label>
      <div className="relative w-full sm:w-60">
        <select
          id="application-stage-filter"
          value={value}
          onChange={(event) => {
            const href = event.currentTarget.value;
            startTransition(() => {
              setValue(href);
              router.push(href);
            });
          }}
          className="h-10 w-full cursor-pointer appearance-none rounded-lg border border-slate-200 bg-white py-2 pl-3 pr-9 text-sm font-medium text-slate-900 hover:border-blue-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        >
          {options.map(({ href, label }) => (
            <option key={href} value={href}>{label}</option>
          ))}
        </select>
        <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
      </div>
    </div>
  );
}
