import { Search } from 'lucide-react';
import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export interface DocumentSearchSuggestion {
  id: string;
  title: string;
  detail: string;
  documentNumber: string;
}

interface DocumentSearchInputProps {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  suggestions: DocumentSearchSuggestion[];
  onChange: (value: string) => void;
}

export default function DocumentSearchInput({
  id,
  label,
  placeholder,
  value,
  suggestions,
  onChange,
}: DocumentSearchInputProps) {
  const [focused, setFocused] = useState(false);
  const showSuggestions = focused && value.trim().length > 0 && suggestions.length > 0;

  return (
    <div>
      <Label htmlFor={id} className="mb-2 block text-xs sm:text-sm">{label}</Label>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          id={id}
          type="text"
          placeholder={placeholder}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          className="pl-10 text-sm"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={showSuggestions}
        />
        {showSuggestions && (
          <div
            role="listbox"
            className="absolute left-0 right-0 top-full z-50 mt-1 max-h-72 overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
          >
            {suggestions.map((suggestion) => (
              <button
                key={suggestion.id}
                type="button"
                role="option"
                aria-selected="false"
                className="flex w-full flex-col items-start rounded-sm px-3 py-2 text-left hover:bg-accent hover:text-accent-foreground"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  onChange(suggestion.documentNumber);
                  setFocused(false);
                }}
              >
                <span className="font-medium">{suggestion.title}</span>
                <span className="text-xs text-muted-foreground">{suggestion.detail}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
