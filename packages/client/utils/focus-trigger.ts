// Safari does not focus buttons on pointer activation. Keep the active control
// as the focus target for the dialog and its keyboard navigation.
export function focusTrigger(event: MouseEvent) {
  if (event.currentTarget instanceof HTMLElement)
    event.currentTarget.focus({ preventScroll: true })
}
