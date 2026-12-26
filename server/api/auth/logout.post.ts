import { logoutUser } from '../../utils/identity'
export default defineEventHandler((event) => logoutUser(event))
