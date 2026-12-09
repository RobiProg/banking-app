import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ScreenHeader } from '../../../components/common/ScreenHeader';
import { LoadingState } from '../../../components/common/LoadingState';
import { ErrorState } from '../../../components/common/ErrorState';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Badge } from '../../../components/ui/Badge';
import { Icon } from '../../../components/ui/Icon';
import {
  InterbankDetailRow,
  InterbankStepBar,
  SimulatedRailBanner,
} from '../../../components/interbank/InterbankPrimitives';
import { colors } from '../../../constants/colors';
import { spacing } from '../../../constants/layout';
import { ROUTES } from '../../../constants/routes';
import { verifyInterbankRecipient } from '../../../services/interbank';
import type { InterbankRecipientVerification } from '../../../types/interbank';
import { useInterbankDraft } from './_context';

/**
 * Screen 4: Recipient Verification.
 * Calls server-side `ib_verify_recipient` via SimulatorAdapter.
 */
export default function InterbankVerifyRecipientScreen() {
  const router = useRouter();
  const { draft, patchDraft } = useInterbankDraft();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [verification, setVerification] = useState<InterbankRecipientVerification | null>(
    draft.verification,
  );

  async function runVerification() {
    if (!draft.bank || !draft.rail || !draft.accountNumber) {
      setError('Missing bank or account details.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const res = await verifyInterbankRecipient(draft.bank.id, draft.accountNumber, draft.rail);
    setLoading(false);
    if (res.errorMessage || !res.data) {
      setError(res.errorMessage ?? 'Could not verify recipient account.');
      return;
    }
    setVerification(res.data);
    patchDraft({ verification: res.data });
  }

  useEffect(() => {
    runVerification();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.bank?.id, draft.accountNumber, draft.rail]);

  function handleContinue() {
    if (!verification) return;
    router.push(ROUTES.interbankAmount);
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenHeader
        title="Recipient Verification"
        subtitle={`${draft.rail ?? ''} • ${draft.bank?.short_name ?? ''}`}
      />

      {loading ? (
        <View style={styles.center}>
          <LoadingState label="Verifying fictional external account…" />
        </View>
      ) : error || !verification ? (
        <View style={styles.center}>
          <ErrorState
            title="Verification failed"
            message={error ?? 'Recipient account could not be verified.'}
            onRetry={() => router.back()}
            retryLabel="Edit account number"
          />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <InterbankStepBar step={4} />
          <SimulatedRailBanner rail={draft.rail} />

          <Card style={styles.verifiedCard}>
            <View style={styles.verifiedHeader}>
              <View style={styles.checkCircle}>
                <Icon name="check" size={24} color={colors.success} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.verifiedTitle}>Recipient Verified</Text>
                <Text style={styles.verifiedSubtitle}>
                  Simulated directory lookup succeeded
                </Text>
              </View>
              <Badge label="Simulated Account" variant="primary" />
            </View>

            <View style={styles.divider} />

            <InterbankDetailRow label="Account Title" value={verification.account_title} />
            <InterbankDetailRow label="Destination Bank" value={verification.bank_name} />
            <InterbankDetailRow label="Account Number" value={verification.account_number} mono />
            <InterbankDetailRow label="Branch Name" value={verification.branch_name} />
            <InterbankDetailRow label="Routing Number" value={verification.routing_number} mono />
            <InterbankDetailRow
              label="Account Type"
              value={verification.account_type.toUpperCase()}
            />
            <InterbankDetailRow
              label="Account Status"
              value={verification.status.toUpperCase()}
              valueColor={colors.success}
            />
          </Card>

          {verification.simulation_behavior !== 'normal' && (
            <View style={styles.testNote}>
              <Icon name="alert" size={16} color={colors.warning} />
              <Text style={styles.testNoteText}>
                Test account simulation mode:{' '}
                {verification.simulation_behavior === 'always_fail'
                  ? 'Configured to simulate a switch failure + automatic refund.'
                  : 'Configured to simulate a bank return + automatic refund.'}
              </Text>
            </View>
          )}

          <Button title="Continue to Amount" onPress={handleContinue} size="lg" />
          <Button
            title="Change Account Number"
            variant="outline"
            onPress={() => router.back()}
          />
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, padding: spacing.base, justifyContent: 'center' },
  scroll: { padding: spacing.base, paddingBottom: spacing.xxl, gap: spacing.base },
  verifiedCard: { padding: spacing.base, gap: spacing.xs },
  verifiedHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: 4 },
  checkCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.successBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  verifiedTitle: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  verifiedSubtitle: { fontSize: 12, color: colors.textSecondary, marginTop: 1 },
  divider: { height: 1, backgroundColor: colors.border, marginVertical: spacing.xs },
  testNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.warningBg,
    borderWidth: 1,
    borderColor: colors.warningBorder,
    borderRadius: 10,
    padding: spacing.md,
  },
  testNoteText: { flex: 1, fontSize: 12, color: colors.warning, fontWeight: '600' },
});
