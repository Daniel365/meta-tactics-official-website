import { currentGuest } from '../../utils/identity'
export default defineEventHandler((event) => { const g = currentGuest(event, true); return { guest_id: g?.id ?? null } })
