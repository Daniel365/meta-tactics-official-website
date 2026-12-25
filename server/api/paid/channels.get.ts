import { paymentChannels } from '../../utils/payment'

/** 收银台渠道可用性：未开通渠道不展示下单入口，只明示手工通道。 */
export default defineEventHandler(() => paymentChannels())
