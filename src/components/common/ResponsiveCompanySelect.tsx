import { useMemo, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/ui/drawer';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';

type CompanyOption = {
  value: string;
  label: string;
};

type ResponsiveCompanySelectProps = {
  value: string;
  onValueChange: (value: string) => void;
  options: CompanyOption[];
  placeholder: string;
  title: string;
  compact?: boolean;
  triggerClassName?: string;
  contentAlign?: 'start' | 'center' | 'end';
  contentClassName?: string;
};

export default function ResponsiveCompanySelect({
  value,
  onValueChange,
  options,
  placeholder,
  title,
  compact = false,
  triggerClassName,
  contentAlign = 'start',
  contentClassName,
}: ResponsiveCompanySelectProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [search, setSearch] = useState('');
  const selectedOption = options.find((option) => option.value === value);
  const filteredOptions = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return query ? options.filter((option) => option.label.toLocaleLowerCase().includes(query)) : options;
  }, [options, search]);

  const handleOpenChange = (open: boolean) => {
    setMobileOpen(open);
    if (!open) setSearch('');
  };

  const handleSelect = (nextValue: string) => {
    onValueChange(nextValue);
    handleOpenChange(false);
  };

  return (
    <>
      <div className={compact ? 'hidden md:contents' : 'hidden min-w-0 md:block'}>
        <Select value={value || undefined} onValueChange={onValueChange}>
          <SelectTrigger className={cn(compact && 'h-full w-11 shrink-0 rounded-none border-0 border-l border-input bg-transparent px-3 shadow-none focus:ring-0 focus-visible:ring-0', triggerClassName)}>
            {compact ? <span className="sr-only">{placeholder}</span> : <SelectValue placeholder={placeholder} />}
          </SelectTrigger>
          <SelectContent align={contentAlign} className={contentClassName}>
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className={compact ? 'flex h-full w-11 shrink-0 md:hidden' : 'min-w-0 md:hidden'}>
        <Button
          type="button"
          variant={compact ? 'ghost' : 'outline'}
          className={cn(
            compact
              ? 'h-full w-full rounded-none border-0 border-l border-input px-3'
              : 'mt-2 h-10 w-full justify-between font-normal',
            triggerClassName
          )}
          aria-label={title}
          onClick={() => handleOpenChange(true)}
        >
          {compact ? <span className="sr-only">{placeholder}</span> : <span className={cn('truncate', !selectedOption && 'text-muted-foreground')}>{selectedOption?.label || placeholder}</span>}
          <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </div>

      <Drawer open={mobileOpen} onOpenChange={handleOpenChange}>
        <DrawerContent className="max-h-[85dvh]">
          <DrawerHeader className="text-left">
            <DrawerTitle>{title}</DrawerTitle>
            <DrawerDescription>Choose a shop or company.</DrawerDescription>
          </DrawerHeader>
          <div className="px-4">
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search shops..."
              aria-label="Search shops"
            />
          </div>
          <div className="max-h-[55dvh] overflow-y-auto p-4 pt-2">
            {filteredOptions.length > 0 ? filteredOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                className="flex min-h-11 w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-sm hover:bg-accent"
                onClick={() => handleSelect(option.value)}
              >
                <span className="break-words">{option.label}</span>
                {option.value === value && <Check className="h-4 w-4 shrink-0" />}
              </button>
            )) : (
              <p className="py-6 text-center text-sm text-muted-foreground">No shops found.</p>
            )}
          </div>
        </DrawerContent>
      </Drawer>
    </>
  );
}
