import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ScreenHeader } from '../../../components/common/ScreenHeader';
import { ErrorState } from '../../../components/common/ErrorState';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { TextInput } from '../../../components/ui/TextInput';
import {
  InterbankStepBar,
  SimulatedRailBanner,
} from '../../../components/interbank/InterbankPrimitives';
import { colors } from '../../../constants/colors';
import { radius, spacing } from '../../../constants/layout';
import { ROUTES } from '../../../constants/routes';
import { useInterbankDraft } from './_context';

const SAMPLE_ACCOUNTS_BY_BANK: Record<string, { acc: string; label: string }[]> = {
  SHAP: [
    { acc: 'SH1001002001', label: 'Tanvir Ahmed Chowdhury (Active)' },
    { acc: 'SH1001002002', label: 'Nusrat Jahan Mim (Active)' },
    { acc: 'SH1001002999', label: 'Frozen Test Beneficiary (Frozen)' },
  ],
  SUND: [
    { acc: 'SU2001003001', label: 'Mahmudul Hasan Arif (Active)' },
    { acc: 'SU2001003002', label: 'Padma Delta Traders Ltd (Corporate)' },
    { acc: 'SU2001003888', label: 'Return Simulation Account (Returns)' },
  ],
  CHIT: [
    { acc: 'CH3001004001', label: 'Farhana Yasmin (Active)' },
    { acc: 'CH3001004777', label: 'Decline Simulation Account (Fails)' },
  ],
  BARI: [{ acc: 'BA4001005001', label: 'Kamrul Islam Khan (Active)' }],
  SANG: [{ acc: 'SA5001006001', label: 'Sadia Afrin (NPSB/BEFTN)' }],
  LALB: [{ acc: 'LA6001007001', label: 'Mehedi Hasan Shuvo (Active)' }],
  NAVR: [{ acc: 'NA7001008001', label: 'Tasnim Tabassum (RTGS/NPSB)' }],
  CORL: [{ acc: 'CO8001009001', label: 'Ashraful Alam (Active)' }],
};

/**
 * Screen 3: Recipient Account Entry.
 */
export default function InterbankAccountEntryScreen() {
  const router = useRouter();
  const { draft, patchDraft } = useInterbankDraft();
  const [accountNumber, setAccountNumber] = useState(draft.accountNumber);
  const [inputError, setInputError] = useState<string | null>(null);

  if (!draft.bank || !draft.rail) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScreenHeader title="Recipient Account" />
        <View style={styles.center}>
          <ErrorState
            title="Select a bank first"
            message="Please choose a transfer method and destination bank."
            onRetry={() => router.replace(ROUTES.interbank)}
            retryLabel="Start over"
          />
        </View>
      </SafeAreaView>
    );
  }

  const samples = SAMPLE_ACCOUNTS_BY_BANK[draft.bank.bank_code] ?? [];

  function handleContinue() {
    const clean = accountNumber.replace(/\s+/g, '').trim().toUpperCase();
    if (clean.length < 6 || clean.length > 24) {
      setInputError('Enter a valid fictional account number (6–24 characters).');
      return;
    }
    patchDraft({ accountNumber: clean, verification: null });
    router.push(ROUTES.interbankVerifyRecipient);
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenHeader
        title="Recipient Account"
        subtitle={`${draft.rail} • ${draft.bank.short_name}`}
      />

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <InterbankStepBar step={3} />
        <SimulatedRailBanner rail={draft.rail} />

        <Card variant="surface" style={styles.bankSummary}>
          <Text style={styles.summaryCaption}>Selected Destination Bank</Text>
          <Text style={styles.summaryBank}>{draft.bank.name}</Text>
          <Text style={styles.summaryMeta}>
            Code: {draft.bank.bank_code} • Routing Prefix: {draft.bank.routing_prefix}
          </Text>
        </Card>

        <TextInput
          label="External recipient account number"
          placeholder="e.g. SH1001002001"
          value={accountNumber}
          onChangeText={(t) => {
            setAccountNumber(t);
            setInputError(null);
          }}
          autoCapitalize="characters"
          autoCorrect={false}
          leftIcon="card"
          maxLength={24}
          error={inputError}
          autoFocus
        />

        {samples.length > 0 && (
          <View style={styles.samplesSection}>
            <Text style={styles.samplesTitle}>Fictional test accounts at {draft.bank.short_name}</Text>
            <View style={styles.sampleList}>
              {samples.map((s) => (
                <Pressable
                  key={s.acc}
                  accessibilityRole="button"
                  onPress={() => {
                    setAccountNumber(s.acc);
                    setInputError(null);
                  }}
                  style={({ pressed }) => [styles.sampleChip, pressed && styles.pressed]}
                >
                  <Text style={styles.sampleAcc}>{s.acc}</Text>
                  <Text style={styles.sampleLabel} numberOfLines={1}>
                    {s.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}

        <Button
          title="Verify recipient account"
          onPress={handleContinue}
          disabled={!accountNumber.trim()}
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
  bankSummary: { padding: spacing.base, gap: 2 },
  summaryCaption: {
    fontSize: 11,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    fontWeight: '700',
  },
  summaryBank: { fontSize: 16, fontWeight: '700', color: colors.textPrimary, marginTop: 2 },
  summaryMeta: { fontSize: 12, color: colors.textSecondary },
  samplesSection: { gap: spacing.xs },
  samplesTitle: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  sampleList: { gap: spacing.xs },
  sampleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
  pressed: { opacity: 0.85 },
  sampleAcc: { fontSize: 13, fontWeight: '700', color: colors.primary, fontFamily: 'monospace' },
  sampleLabel: { fontSize: 12, color: colors.textSecondary, flex: 1, textAlign: 'right' },
});
