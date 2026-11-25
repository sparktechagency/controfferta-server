export enum NotificationType {
  AccountUpdated = 'account_updated',
  CouponCreated = 'coupon_created',
  PolicyUpdated = 'policy_updated',
  RefundFailed = 'refund_failed',

  // Provider in-app notification types
  NewMatchingLead = 'new_matching_lead',
  LeadStatusChanged = 'lead_status_changed',
  CreditPurchaseSuccess = 'credit_purchase_success',
  CreditPurchaseFailed = 'credit_purchase_failed',
  CreditRefunded = 'credit_refunded',
  LowCreditBalance = 'low_credit_balance',
}

export enum NotificationQueueJob {
  BroadcastToUsers = 'broadcast-to-users',
  NotifyMatchingProviders = 'notify-matching-providers',
}
