'use client';

import { ChevronDown, ChevronUp } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

/** "Expandir / Recolher" button for a settings card or one of its fields. */
export function CardToggle({
  open,
  onToggle,
  label,
}: {
  open: boolean;
  onToggle: (open: boolean) => void;
  /** What it opens, for screen readers. */
  label: string;
}) {
  const t = useTranslations('Settings.aiConfig');
  const action = open ? t('promptCollapse') : t('promptExpand');
  const Icon = open ? ChevronUp : ChevronDown;
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      aria-expanded={open}
      aria-label={`${action}: ${label}`}
      onClick={() => onToggle(!open)}
    >
      <Icon className="mr-1 h-4 w-4" />
      {action}
    </Button>
  );
}
