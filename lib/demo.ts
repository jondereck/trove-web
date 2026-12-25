import demoPayload from '@/data/demo-library.json'
import type { BackupPayload } from './types'
import { excludeVaultSaves } from './libraryCore'

export function getDemoLibrary(): BackupPayload {
  const payload = demoPayload as BackupPayload
  return {
    ...payload,
    saves: excludeVaultSaves(payload.saves).filter(save => !save.deleted_at),
  }
}
