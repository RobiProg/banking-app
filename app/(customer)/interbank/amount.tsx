import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ScreenHeader } from '../../../components/common/ScreenHeader';
import { LoadingState } from '../../../components/common/LoadingState';
import { ErrorState } from '../../../components/common/ErrorState';
import { Money } from '../../../components/common/Money';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { TextInput } from '../../../components/ui/TextInput';
import { FormErrorBanner } from '../../../components/auth/FormErrorBanner';
import {
  InterbankStepBar,
  SimulatedRailBanner,
} from '../../../components/interbank/InterbankPrimitives';
import { colors } from '../../../constants/colors';
import { radius, spacing } from '../../../constants/layout';
import { ROUTES } from '../../../constants/routes';
import { useAccount } from '../../../hooks/useAccount';
import { parseAmount } from '../../../types/db';
import { quoteInterbankFee } from '../../../services/interbank';
import { INTERBANK_RAIL_SPECS } from '../../../types/interbank';
import { formatBDT, isValidBankingAmount } from '../../../utils/format';
import { useInterbankDraft } from './_context';

const PURPOSE_PRESETS = [
  'Family Support',
  'Invoice / Vendor Payment',
  'Education Fee',
  'Rent & Utilities',
  'Personal Savings',
];

/**
 * Screen 5: Amount and Transfer Purpose.
 */
export default function InterbankAmountScreen() {
  const router = useRouter();
  const { draft, patchDraft } = useInterbankDraft();
  const { account, loading, errorMessage, reload } = useAccount();

  const [amount, setAmount] = useState(draft.amount);
  const [purpose, setPurpose] = useState(draft.purpose || PURPOSE_PRESETS[0]);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  if (loading) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScreenHeader title="Amount & Purpose" />
        <View style={styles.center}>
          <LoadingState label="Loading SmartBank balance…" />
        </View>
      </SafeAreaView>
    );
  }

  if (errorMessage || !account || !draft.rail || !draft.verification) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScreenHeader title="Amount & Purpose" />
        <View style={styles.center}>
          <ErrorState
            title="Cannot continue"
            message={errorMessage ?? 'Please complete recipient verification first.'}
            onRetry={!account ? reload : () => router.replace(ROUTES.interbank)}
          />
        </View>
      </SafeAreaView>
    );
  }

  if (account.status !== 'active') {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScreenHeader title="Amount & Purpose" />
        <View style={styles.center}>
          <ErrorState
            title="Account inactive"
            message="Your SmartBank account is not active and cannot initiate interbank transfers."
          />
        </View>
      </SafeAreaView>
    );
  }

  const rail = draft.rail;
  const spec = INTERBANK_RAIL_SPECS[rail];
  const balanceNum = parseAmount(account.balance);
  const amountCheck = isValidBankingAmount(amount, spec.maxAmount);
  const amountNum = amountCheck.value ?? 0;

  const belowRailMin = amountCheck.ok && amountNum < spec.minAmount;
  const estTotalDebit = amountCheck.ok ? amountNum + spec.totalCharge : 0;
  const overBalance = amountCheck.ok && estTotalDebit > balanceNum;

  const presets =
    rail === 'RTGS'
      ? [100000, 150000, 250000, 500000]
      : rail === 'NPSB'
      ? [500, 1000, 5000, 25000]
      : [1000, 5000, 20000, 50000];

  const inlineAmountError =
    amount.length > 0 && !amountCheck.ok
      ? amountCheck.message
      : belowRailMin
      ? `${rail} requires a minimum of ${formatBDT(spec.minAmount)}.`
      : overBalance
      ? `Total debit (${formatBDT(estTotalDebit)} incl. charges) exceeds available balance.`
      : null;

  async function handleQuoteAndReview() {
    if (!amountCheck.ok || belowRailMin || overBalance) return;
    const cleanPurpose = purpose.trim();
    if (cleanPurpose.length < 2) {
      setQuoteError('Please enter a transfer purpose (at least 2 characters).');
      return;
    }

    setQuoting(true);
    setQuoteError(null);
    const res = await quoteInterbankFee(rail, amountNum);
    setQuoting(false);

    if (res.errorMessage || !res.data) {
      setQuoteError(res.errorMessage ?? 'Could not retrieve fee quote.');
      return;
    }

    patchDraft({
      amount: amountNum.toFixed(2),
      purpose: cleanPurpose,
      quote: res.data,
    });
    router.push(ROUTES.interbankReview);
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenHeader
        title="Amount & Purpose"
        subtitle={`${rail} to ${draft.verification.account_title}`}
      />

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <InterbankStepBar step={5} />
        <SimulatedRailBanner rail={rail} />

        {quoteError && <FormErrorBanner message={quoteError} />}

        <Card variant="surface" style={styles.balanceCard}>
          <View>
            <Text style={styles.balanceLabel}>Source SmartBank Account</Text>
            <Text style={styles.sourceAcc}>{account.account_number}</Text>
          </View>
          <View style={styles.balanceRight}>
            <Text style={styles.balanceLabel}>Available (BDT)</Text>
            <Money value={account.balance} size="medium" />
          </View>
        </Card>

        <TextInput
          label={`Transfer amount (৳ BDT) • ${formatBDT(spec.minAmount)} – ${formatBDT(spec.maxAmount)}`}
          placeholder={rail === 'RTGS' ? '100000.00' : '1000.00'}
          value={amount}
          onChangeText={(v) => {
            setAmount(v);
            setQuoteError(null);
          }}
          keyboardType="decimal-pad"
          leftIcon="dollar"
          error={inlineAmountError}
          autoFocus
        />

        <View style={styles.presetRow}>
          {presets.map((p) => (
            <Pressable
              key={p}
              accessibilityRole="button"
              onPress={() => {
                setAmount(String(p));
                setQuoteError(null);
              }}
              style={({ pressed }) => [styles.presetChip, pressed && styles.pressed]}
            >
              <Text style={styles.presetText}>{formatBDT(p)}</Text>
            </Pressable>
          ))}
        </View>

        {amountCheck.ok && !belowRailMin && (
          <Card variant="surface" style={styles.quotePreview}>
            <View style={styles.quoteRow}>
              <Text style={styles.quoteLabel}>Principal Amount</Text>
              <Text style={styles.quoteValue}>{formatBDT(amountNum)}</Text>
            </View>
            <View style={styles.quoteRow}>
              <Text style={styles.quoteLabel}>{rail} Fee + 15% VAT</Text>
              <Text style={[styles.quoteValue, spec.totalCharge === 0 && styles.freeText]}>
                {spec.totalCharge === 0
                  ? '৳0.00 (Free)'
                  : `${formatBDT(spec.fee)} + ${formatBDT(spec.vat)}`}
              </Text>
            </View>
            <View style={styles.divider} />
            <View style={styles.quoteRow}>
              <Text style={styles.totalLabel}>Estimated Total Debit</Text>
              <Text style={styles.totalValue}>{formatBDT(estTotalDebit)}</Text>
            </View>
          </Card>
        )}

        <View style={styles.purposeSection}>
          <Text style={styles.purposeTitle}>Transfer Purpose</Text>
          <View style={styles.purposeChips}>
            {PURPOSE_PRESETS.map((p) => {
              const active = purpose === p;
              return (
                <Pressable
                  key={p}
                  accessibilityRole="button"
                  onPress={() => setPurpose(p)}
                  style={[styles.purposeChip, active && styles.purposeChipActive]}
                >
                  <Text style={[styles.purposeChipText, active && styles.purposeChipTextActive]}>
                    {p}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <TextInput
            label="Purpose / Narration"
            placeholder="Describe purpose of transfer"
            value={purpose}
            onChangeText={setPurpose}
            maxLength={120}
            leftIcon="document"
          />
        </View>

        <Button
          title="Review Fee & Summary"
          onPress={handleQuoteAndReview}
          loading={quoting}
          disabled={!amountCheck.ok || belowRailMin || overBalance || purpose.trim().length < 2}
          size="lg"
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, padding: spacing.base, justifyContent: 'center' },
  scroll: { padding: spacing.base, paddingBottom: spacing.xxl, gap: spacing.base },
  balanceCard: {
    padding: spacing.base,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  balanceLabel: { fontSize: 11, color: colors.textSecondary, fontWeight: '700', textTransform: 'uppercase' },
  sourceAcc: { fontSize: 15, fontWeight: '700', color: colors.textPrimary, marginTop: 2 },
  balanceRight: { alignItems: 'flex-end' },
  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  presetChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: 999,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pressed: { opacity: 0.85 },
  presetText: { fontSize: 12, fontWeight: '700', color: colors.primary },
  quotePreview: { padding: spacing.base, gap: spacing.xs },
  quoteRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  quoteLabel: { fontSize: 13, color: colors.textSecondary },
  quoteValue: { fontSize: 13, fontWeight: '600', color: colors.textPrimary },
  freeText: { color: colors.success },
  divider: { height: 1, backgroundColor: colors.border, marginVertical: 4 },
  totalLabel: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  totalValue: { fontSize: 15, fontWeight: '800', color: colors.primary },
  purposeSection: { gap: spacing.sm },
  purposeTitle: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  purposeChips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  purposeChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  purposeChipActive: { backgroundColor: colors.primaryLight, borderColor: colors.primary },
  purposeChipText: { fontSize: 12, fontWeight: '600', color: colors.textSecondary },
  purposeChipTextActive: { color: colors.primary, fontWeight: '700' },
});
