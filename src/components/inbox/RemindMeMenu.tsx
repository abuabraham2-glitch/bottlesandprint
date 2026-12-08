import { useRef, useState } from "react";
import { format, parseISO, startOfDay } from "date-fns";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent } from "@/components/ui/popover";
import { Anchor as PopoverAnchor } from "@radix-ui/react-popover";
import { reminderOptions } from "@/lib/reminders";

export function RemindMeMenu({ value, onChange, showSelectedDate = false, disabled = false }: {
  value: string | null;
  onChange: (date: string | null) => void;
  showSelectedDate?: boolean;
  disabled?: boolean;
}) {
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const pickRequested = useRef(false);
  const now = new Date();
  return (
    <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
      <DropdownMenu modal={false} open={menuOpen} onOpenChange={setMenuOpen}>
        <PopoverAnchor asChild>
          <DropdownMenuTrigger asChild>
            <Button type="button" size="sm" variant="outline" disabled={disabled} className="rounded-xl gap-1 text-xs min-h-[44px]">
              <Bell size={12} /> {showSelectedDate && value ? `Remind me: ${format(parseISO(value), "MMM d")}` : "Remind me"}
            </Button>
          </DropdownMenuTrigger>
        </PopoverAnchor>
        <DropdownMenuContent align="end" className="w-64" onCloseAutoFocus={(event) => {
          if (pickRequested.current) {
            event.preventDefault();
            pickRequested.current = false;
            requestAnimationFrame(() => setCalendarOpen(true));
          }
        }}>
          {reminderOptions(now).map((option) => (
            <DropdownMenuItem key={option.label} onSelect={() => onChange(option.date)}>
              <span>{option.label}</span>
              <span className="ml-auto text-muted-foreground">{format(parseISO(option.date), "M/d/yy")}</span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => { pickRequested.current = true; }}>Pick a date...</DropdownMenuItem>
          {value && <DropdownMenuItem onSelect={() => onChange(null)}>Clear reminder</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
      <PopoverContent align="end" className="w-auto p-0">
        <Calendar mode="single" selected={value ? parseISO(value) : undefined} defaultMonth={value ? parseISO(value) : now}
          disabled={{ before: startOfDay(now) }} initialFocus
          onSelect={(date) => { if (date) { onChange(format(date, "yyyy-MM-dd")); setCalendarOpen(false); } }} />
      </PopoverContent>
    </Popover>
  );
}