import { Check } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import * as Dropdown from '@radix-ui/react-dropdown-menu'
import { cx } from './ui'

/* ---------- Pull-down menu ---------- */

export interface MenuItem {
  label: string
  icon?: ReactNode
  /** Défini : l’élément est une option, cochée ou non. */
  checked?: boolean
  destructive?: boolean
  disabled?: boolean
  onSelect: () => void
}

/**
 * Menu déroulant iOS : liste flottante, coche à gauche, icône à droite.
 * Le portail reste dans la feuille active pour que le clavier puisse atteindre les options.
 */
export function Menu({ label, button, items, className, align = 'end', disabled }: {
  label: string
  button: ReactNode
  items: (MenuItem | 'separator')[]
  className?: string
  align?: 'start' | 'end'
  disabled?: boolean
}) {
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null)
  const checked = items.find(item => item !== 'separator' && item.checked)
  const hasOptions = items.some(item => item !== 'separator' && item.checked !== undefined)
  return <Dropdown.Root modal={false}>
    <Dropdown.Trigger ref={setTrigger} type="button" aria-label={label} disabled={disabled} className={className}>
      {button}
    </Dropdown.Trigger>
    <Dropdown.Portal container={trigger?.closest('dialog') ?? undefined}>
      <Dropdown.Content aria-label={label} align={align} sideOffset={6} collisionPadding={8} loop
        className="fitness-menu" onCloseAutoFocus={event => {
          // Une commande peut déjà avoir ouvert une autre feuille.
          const dialog = document.activeElement?.closest('dialog')
          if (dialog && !dialog.contains(trigger)) event.preventDefault()
        }}>
        <Dropdown.RadioGroup value={checked && checked !== 'separator' ? checked.label : ''}>
          {items.map((item, index) => {
            if (item === 'separator') return <Dropdown.Separator key={index} className="my-1 border-t border-sep" />
            const content = <>
              {hasOptions && <span aria-hidden className="grid w-5 shrink-0 place-items-center">{item.checked && <Check size={17} />}</span>}
              <span className="min-w-0 flex-1 wrap-anywhere">{item.label}</span>
              {item.icon && <span aria-hidden className="grid w-6 shrink-0 place-items-center">{item.icon}</span>}
            </>
            const props = { disabled: item.disabled, textValue: item.label,
              className: cx('fitness-menu-item', item.destructive && 'text-red'),
              onSelect: () => { trigger?.focus({ preventScroll: true }); item.onSelect() } }
            return item.checked === undefined
              ? <Dropdown.Item key={item.label} {...props}>{content}</Dropdown.Item>
              : <Dropdown.RadioItem key={item.label} value={item.label} {...props}>{content}</Dropdown.RadioItem>
          })}
        </Dropdown.RadioGroup>
      </Dropdown.Content>
    </Dropdown.Portal>
  </Dropdown.Root>
}

/** Déclencheur de menu en capsule : valeur actuelle et chevrons, comme un bouton « pull-down » d’iOS. */
export const pillClass = 'pressable inline-flex min-h-11 max-w-full items-center gap-2 rounded-[12px] bg-surface px-3 text-subhead font-semibold disabled:text-label-3'
