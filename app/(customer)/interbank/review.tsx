import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ScreenHeader } from '../../../components/common/ScreenHeader';
import { ErrorState } from '../../../components/common/ErrorState';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Badge } from '../../../components/ui/Badge';
import {
  InterbankDetailRow,
  InterbankStepBar,
  SimulatedRailBanner,
} from '../../../components/interbank/InterbankPrimitives';
import { colors } from '../../../constants/colors';
import { spacing } from '../../../constants/layout';
import { ROUTES } from '../../../constants/routes';
import { useAccount } from '../../../hooks/useAccount';
import { parseAmount } from '../../../types/db';
import { generateInterbankIdempotencyKey } from '../../../services/interbank';
import { formatBDT } from '../../../utils/format';
import { useInterbankDraft } from './_context';

/**
 * Screen 6: Fee and Transaction Review.
 * Displays authoritative quote breakdown and generates a fresh idempotency key.
 */
export default function InterbankReviewScreen() {
  const router = useRouter();
  const { draft, patchDraft } = useInterbankDraft();
  const { account } = useAccount();

  if (!draft.rail || !draft.bank || !draft.verification || !draft.quote) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScreenHeader title="Review Transfer" />
        <View style={styles.center}>
          <ErrorState
            title="Transfer details missing"
            message="Please restart the interbank transfer flow."
            onRetry={() => router.replace(ROUTES.interbank)}
            retryLabel="Start over"
          />
        </View>
      </SafeAreaView>
    );
  }

  const { quote, verification, bank, rail } = draft;
  const balanceNum = parseAmount(account?.balance);
  const remainingBalance = Math.max(0, balanceNum - quote.total_debit_amount);

  function handleProceedToPin() {
    patchDraft({
      idempotencyKey: generateInterbankIdempotencyKey(),
      forcedOutcome: null,
    });
    router.push(ROUTES.interbankPin);
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenHeader title="Review & Charges" subtitle={`${rail} • Simulated Transfer`} />

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <InterbankStepBar step={6} />
        <SimulatedRailBanner rail={rail} />

        <Card style={styles.heroCard}>
          <Text style={styles.heroLabel}>Total Amount to Debit</Text>
          <Text style={styles.heroAmount}>{formatBDT(quote.total_debit_amount)}</Text>
          <Badge label={`${rail} • ${quote.currency}`} variant="primary" />
          <Text style={styles.etaText}>{quote.settlement_eta}</Text>
        </Card>

        <Card style={styles.card}>
          <Text style={styles.sectionTitle}>Destination & Recipient</Text>
          <InterbankDetailRow label="Recipient Name" value={verification.account_title} />
          <InterbankDetailRow label="Destination Bank" value={bank.name} />
          <InterbankDetailRow label="Account Number" value={verification.account_number} mono />
          <InterbankDetailRow label="Branch" value={verification.branch_name} />
          <InterbankDetailRow label="Routing Number" value={verification.routing_number} mono />
          <InterbankDetailRow label="Purpose" value={draft.purpose} />
        </Card>

        <Card style={styles.card}>
          <Text style={styles.sectionTitle}>Fee & Balance Breakdown</Text>
          <InterbankDetailRow label="Transfer Principal" value={formatBDT(quote.transfer_amount)} />
          <InterbankDetailRow
            label={`${rail} Rail Fee`}
            value={quote.fee_amount === 0 ? '৳0.00 (Free)' : formatBDT(quote.fee_amount)}
            valueColor={quote.fee_amount === 0 ? colors.success : undefined}
          />
          <InterbankDetailRow label="VAT on Fee (15%)" value={formatBDT(quote.vat_amount)} />
          <View style={styles.divider} />
          <InterbankDetailRow
            label="Total Debit"
            value={formatBDT(quote.total_debit_amount)}
            valueColor={colors.primary}
          />
          {account && (
            <InterbankDetailRow
              label="Balance After Debit"
              value={formatBDT(remainingBalance)}
            />
          )}
        </Card>

        <Button
          title="Proceed to PIN Confirmation"
          onPress={handleProceedToPin}
          size="lg"
          icon="lock"
        />
        <Button title="Edit Amount" variant="outline" onPress={() => router.back()} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, padding: spacing.base, justifyContent: 'center' },
  scroll: { padding: spacing.base, paddingBottom: spacing.xxl, gap: spacing.base },
  heroCard: { padding: spacing.lg, alignItems: 'center', gap: 6 },
  heroLabel: { fontSize: 12, color: colors.textSecondary, fontWeight: '700', textTransform: 'uppercase' },
  heroAmount: { fontSize: 30, fontWeight: '800', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  etaText: { fontSize: 12, color: colors.textSecondary, textAlign: 'center', marginTop: 4 },
  card: { padding: spacing.base, gap: 2 },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: colors.textPrimary, marginBottom: spacing.xs },
  divider: { height: 1, backgroundColor: colors.border, marginVertical: spacing.xs },
});
