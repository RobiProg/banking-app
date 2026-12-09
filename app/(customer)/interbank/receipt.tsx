import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ScreenHeader } from '../../../components/common/ScreenHeader';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Icon, type IconName } from '../../../components/ui/Icon';
import {
  InterbankDetailRow,
  InterbankStatusBadge,
  SimulatedRailBanner,
} from '../../../components/interbank/InterbankPrimitives';
import { colors } from '../../../constants/colors';
import { spacing } from '../../../constants/layout';
import { ROUTES, interbankTransferDetailsPath } from '../../../constants/routes';
import { formatBDT, formatDateTime } from '../../../utils/format';
import { useInterbankDraft } from './_context';

/**
 * Screen 9: Success / Failure / Queued Receipt.
 */
export default function InterbankReceiptScreen() {
  const router = useRouter();
  const { draft, resetDraft } = useInterbankDraft();
  const tx = draft.finalTransfer ?? draft.initiatedTransfer;

  if (!tx) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScreenHeader title="Transfer Receipt" showBack={false} />
        <View style={styles.emptyWrap}>
          <Button title="Return to Dashboard" onPress={() => router.replace(ROUTES.customer)} />
        </View>
      </SafeAreaView>
    );
  }

  const isSuccess = tx.status === 'successful';
  const isPending = tx.status === 'pending' || tx.status === 'processing';
  const isRefunded = tx.status === 'failed' || tx.status === 'returned' || tx.status === 'reversed';

  const iconName: IconName = isSuccess ? 'check' : isPending ? 'history' : 'alert';
  const iconBg = isSuccess
    ? colors.successBg
    : isPending
    ? colors.warningBg
    : colors.errorBg;
  const iconFg = isSuccess
    ? colors.success
    : isPending
    ? colors.warning
    : colors.error;

  const heading = isSuccess
    ? 'Simulated Transfer Settled'
    : isPending
    ? tx.rail === 'BEFTN'
      ? 'Queued in BEFTN Batch'
      : 'Transfer In Progress'
    : tx.status === 'returned'
    ? 'Transfer Returned & Refunded'
    : 'Transfer Failed & Refunded';

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenHeader
        title="Interbank Receipt"
        subtitle={`${tx.rail} • Simulated`}
        showBack={false}
        rightLabel="Done"
        onPressRight={() => {
          resetDraft();
          router.replace(ROUTES.customer);
        }}
      />

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <SimulatedRailBanner rail={tx.rail} />

        <View style={styles.hero}>
          <View style={[styles.circle, { backgroundColor: iconBg }]}>
            <Icon name={iconName} size={34} color={iconFg} />
          </View>
          <Text style={styles.heroTitle}>{heading}</Text>
          <Text style={styles.heroAmount}>{formatBDT(tx.transfer_amount)}</Text>
          <InterbankStatusBadge status={tx.status} />
        </View>

        {isRefunded && (
          <View style={styles.refundBanner}>
            <Icon name="info" size={16} color={colors.success} />
            <Text style={styles.refundText}>
              Automatic reversal completed: {formatBDT(tx.total_debit_amount)} (principal + charges) has been refunded to your SmartBank balance.
              {tx.failure_reason ? `\nReason: ${tx.failure_reason}` : ''}
            </Text>
          </View>
        )}

        <Card style={styles.card}>
          <InterbankDetailRow label="Reference ID" value={tx.reference} mono />
          <InterbankDetailRow label="Payment Rail" value={`${tx.rail} (Simulated)`} />
          <InterbankDetailRow
            label="Destination Bank"
            value={tx.interbank_banks?.name ?? draft.bank?.name ?? 'External Bank'}
          />
          <InterbankDetailRow label="Recipient" value={tx.recipient_name} />
          <InterbankDetailRow label="Recipient Account" value={tx.recipient_account_number} mono />
          <InterbankDetailRow label="Routing Number" value={tx.routing_number} mono />
          <View style={styles.divider} />
          <InterbankDetailRow label="Principal Amount" value={formatBDT(tx.transfer_amount)} />
          <InterbankDetailRow label="Rail Fee" value={formatBDT(tx.fee_amount)} />
          <InterbankDetailRow label="VAT (15%)" value={formatBDT(tx.vat_amount)} />
          <InterbankDetailRow
            label="Total Debited"
            value={formatBDT(tx.total_debit_amount)}
            valueColor={colors.primary}
          />
          <View style={styles.divider} />
          <InterbankDetailRow label="Purpose" value={tx.purpose} />
          <InterbankDetailRow label="Provider" value={tx.provider_name} />
          {tx.provider_reference && (
            <InterbankDetailRow label="Provider Ref" value={tx.provider_reference} mono />
          )}
          <InterbankDetailRow label="Submitted At" value={formatDateTime(tx.created_at)} />
        </Card>

        <View style={styles.actions}>
          <Button
            title="Track Status & Timeline"
            variant="outline"
            onPress={() => router.push(interbankTransferDetailsPath(tx.id) as any)}
          />
          <Button
            title="Interbank History"
            variant="outline"
            onPress={() => {
              resetDraft();
              router.replace(ROUTES.interbankHistory);
            }}
          />
          <Button
            title="Back to Dashboard"
            onPress={() => {
              resetDraft();
              router.replace(ROUTES.customer);
            }}
            size="lg"
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  emptyWrap: { flex: 1, padding: spacing.base, justifyContent: 'center' },
  scroll: { padding: spacing.base, paddingBottom: spacing.xxl, gap: spacing.base },
  hero: { alignItems: 'center', paddingVertical: spacing.md, gap: 6 },
  circle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  heroTitle: { fontSize: 20, fontWeight: '800', color: colors.textPrimary, textAlign: 'center' },
  heroAmount: { fontSize: 30, fontWeight: '800', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  refundBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    backgroundColor: colors.successBg,
    borderWidth: 1,
    borderColor: colors.successBorder,
    borderRadius: 10,
    padding: spacing.md,
  },
  refundText: { flex: 1, fontSize: 12, lineHeight: 18, color: colors.success, fontWeight: '600' },
  card: { padding: spacing.base, gap: 2 },
  divider: { height: 1, backgroundColor: colors.border, marginVertical: spacing.xs },
  actions: { gap: spacing.sm },
});
