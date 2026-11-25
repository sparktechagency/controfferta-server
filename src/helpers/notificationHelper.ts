import { Types } from 'mongoose';
import { NotificationType } from '../app/modules/notification/notification.constant';
import { INotification } from '../app/modules/notification/notification.interface';
import { Notification } from '../app/modules/notification/notification.model';
import { Provider } from '../app/modules/provider/provider.model';
import { LeadAccess } from '../app/modules/leadAccess/leadAccess.model';

export const LOW_CREDIT_THRESHOLD = 10;

export const sendNotifications = async (
  data: Partial<INotification>,
  options: { saveToDB?: boolean } = { saveToDB: true },
): Promise<string> => {
  let createdNotification: any = data;

  if (options.saveToDB !== false) {
    const doc = await Notification.create(data);
    createdNotification = doc.toObject();
  }

  const io = global.io;

  try {
    if (io && data.receiver) {
      io.to(`user:${data.receiver.toString()}`).emit(
        'getNotification',
        createdNotification,
      );
    }
  } catch (error) {
    console.error(`Error while sending notification: ${error}`);
    io?.emit('error', error);
  }

  return 'Notification sent successfully';
};

// ---------------- 1. New Matching Lead ----------------
export const notifyNewMatchingLead = async ({
  leadId,
  categoryId,
  title,
}: {
  leadId: string;
  categoryId: string;
  title: string;
}) => {
  try {
    const matchingProviders = await Provider.find({
      interestedCategories: new Types.ObjectId(categoryId),
    }).select('user');

    for (const provider of matchingProviders) {
      if (!provider.user) continue;

      const alreadyNotified = await Notification.exists({
        receiver: provider.user,
        type: NotificationType.NewMatchingLead,
        referenceId: leadId,
      });

      if (alreadyNotified) continue;

      await sendNotifications({
        receiver: provider.user,
        type: NotificationType.NewMatchingLead,
        title: 'New Matching Lead',
        message: `A new lead matching your categories is available: ${title}`,
        referenceId: leadId,
      });
    }
  } catch (error) {
    console.error('Error notifying matching providers:', error);
  }
};

// ---------------- 2. Lead Status Change ----------------
export const notifyLeadStatusChanged = async ({
  leadId,
  title,
  status,
}: {
  leadId: string;
  title: string;
  status: string;
}) => {
  try {
    const accesses = await LeadAccess.find({
      lead: new Types.ObjectId(leadId),
      isDeleted: false,
    }).populate<{ provider: { user: Types.ObjectId } }>('provider', 'user');

    for (const access of accesses) {
      const userId = access.provider?.user;
      if (!userId) continue;

      const dedupeKey = `${leadId}_${status}`;
      const alreadyNotified = await Notification.exists({
        receiver: userId,
        type: NotificationType.LeadStatusChanged,
        referenceId: dedupeKey,
      });

      if (alreadyNotified) continue;

      await sendNotifications({
        receiver: userId,
        type: NotificationType.LeadStatusChanged,
        title: 'Lead Status Updated',
        message: `The lead "${title}" status has changed to ${status}.`,
        referenceId: dedupeKey,
      });
    }
  } catch (error) {
    console.error('Error notifying lead status changed:', error);
  }
};

// ---------------- 3. Credit Purchase Success ----------------
export const notifyCreditPurchaseSuccess = async ({
  providerId,
  purchaseId,
  creditsAmount,
}: {
  providerId: string;
  purchaseId: string;
  creditsAmount: number;
}) => {
  try {
    const provider = await Provider.findById(providerId).select('user');
    if (!provider?.user) return;

    const alreadyNotified = await Notification.exists({
      receiver: provider.user,
      type: NotificationType.CreditPurchaseSuccess,
      referenceId: purchaseId,
    });

    if (alreadyNotified) return;

    await sendNotifications({
      receiver: provider.user,
      type: NotificationType.CreditPurchaseSuccess,
      title: 'Credit Purchase Successful',
      message: `You have successfully purchased ${creditsAmount} credits.`,
      referenceId: purchaseId,
    });
  } catch (error) {
    console.error('Error notifying credit purchase success:', error);
  }
};

// ---------------- 4. Credit Purchase Failed ----------------
export const notifyCreditPurchaseFailed = async ({
  providerId,
  purchaseId,
  creditsAmount,
}: {
  providerId: string;
  purchaseId: string;
  creditsAmount: number;
}) => {
  try {
    const provider = await Provider.findById(providerId).select('user');
    if (!provider?.user) return;

    const alreadyNotified = await Notification.exists({
      receiver: provider.user,
      type: NotificationType.CreditPurchaseFailed,
      referenceId: purchaseId,
    });

    if (alreadyNotified) return;

    await sendNotifications({
      receiver: provider.user,
      type: NotificationType.CreditPurchaseFailed,
      title: 'Credit Purchase Failed',
      message: `Your purchase of ${creditsAmount} credits could not be completed.`,
      referenceId: purchaseId,
    });
  } catch (error) {
    console.error('Error notifying credit purchase failed:', error);
  }
};

// ---------------- 5. Credit Refunded ----------------
export const notifyCreditRefunded = async ({
  providerId,
  purchaseId,
  creditsAmount,
}: {
  providerId: string;
  purchaseId: string;
  creditsAmount: number;
}) => {
  try {
    const provider = await Provider.findById(providerId).select('user');
    if (!provider?.user) return;

    const alreadyNotified = await Notification.exists({
      receiver: provider.user,
      type: NotificationType.CreditRefunded,
      referenceId: purchaseId,
    });

    if (alreadyNotified) return;

    await sendNotifications({
      receiver: provider.user,
      type: NotificationType.CreditRefunded,
      title: 'Credits Refunded',
      message: `${creditsAmount} credits have been refunded.`,
      referenceId: purchaseId,
    });
  } catch (error) {
    console.error('Error notifying credit refunded:', error);
  }
};

// ---------------- 6. Low Credit Balance ----------------
export const notifyLowCreditBalance = async ({
  providerId,
  currentBalance,
}: {
  providerId: string;
  currentBalance: number;
}) => {
  try {
    if (currentBalance > LOW_CREDIT_THRESHOLD) return;

    const provider = await Provider.findById(providerId).select('user');
    if (!provider?.user) return;

    const dedupeKey = `${providerId}_${currentBalance}`;
    const alreadyNotified = await Notification.exists({
      receiver: provider.user,
      type: NotificationType.LowCreditBalance,
      $or: [{ isRead: false }, { referenceId: dedupeKey }],
    });

    if (alreadyNotified) return;

    await sendNotifications({
      receiver: provider.user,
      type: NotificationType.LowCreditBalance,
      title: 'Low Credit Balance',
      message: `Your credit balance is low (${currentBalance} credits remaining). Top up your credits to continue unlocking leads.`,
      referenceId: dedupeKey,
    });
  } catch (error) {
    console.error('Error notifying low credit balance:', error);
  }
};
