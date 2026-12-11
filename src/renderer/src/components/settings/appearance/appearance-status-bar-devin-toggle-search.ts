import type { StatusBarItem } from '../../../../../shared/ui-chrome/ui-chrome-types'
import { translate } from '@/i18n/i18n'
import { translateSearchKeyword } from '../search/settings-search-keywords'

export function getDevinStatusBarToggleSearchEntry(): {
  id: StatusBarItem
  title: string
  description: string
  keywords: string[]
  toggleDescription: string
} {
  return {
    id: 'devin',
    title: translate('auto.components.settings.appearance.search.devinTitle', 'Devin usage'),
    description: translate(
      'auto.components.settings.appearance.search.devinDescription',
      'Show your Devin quota in the status bar.'
    ),
    keywords: [
      ...translateSearchKeyword(
        'auto.components.settings.appearance.search.896eb53fd4',
        'status bar'
      ),
      ...translateSearchKeyword('auto.components.settings.appearance.search.devin', 'devin'),
      ...translateSearchKeyword('auto.components.settings.appearance.search.00a028f25f', 'usage'),
      // Keeps the English title phrase findable after the title is translated.
      ...translateSearchKeyword(
        'auto.components.settings.appearance.search.devinTitle',
        'Devin usage'
      )
    ],
    toggleDescription: translate(
      'settings.appearance.statusBar.devinToggleDescription',
      'Show daily and weekly quota from your Devin CLI login.'
    )
  }
}
