import type { StudioToastColor } from '../composables/useStudioOverlay'
import { showToast as presentStudioToast } from '../composables/useStudioOverlay'

/**
 * Show a Studio toast notification.
 */
export async function showToast(message: string, color: string = 'success') {
  presentStudioToast({
    message,
    duration: 2000,
    color: (color as StudioToastColor) || 'success',
    position: 'bottom',
  })
}
