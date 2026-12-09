import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Badge, type BadgeVariant } from '../ui/Badge';
import { Icon } from '../ui/Icon';
import { colors } from '../../constants/colors';
import { radius, spacing } from '../../constants/layout';
import type { InterbankRail, InterbankTransferStatus } from '../../types/interbank';

/**
 * Mandatory simulation disclosure banner so simulated interbank transfers
 * are never represented as real Bangladesh Bank settlements.
 */
export function SimulatedRailBanner({ rail }: { rail?: InterbankRail | null }) {
  return (
    <View style={styles.banner}>
      <Icon name="info" size={16} color={colors.accentPurple} />
      <Text style={styles.bannerText}>
        {rail
          ? `Simulated ${rail} Network • Fictional banks & test accounts only. No real money leaves SmartBank.`
          : 'Simulated Interbank Module • Fictional banks & accounts only. Not connected to live RTGS, NPSB, or BEFTN networks.'}
      </Text>
    </View>
  );
}

const STATUS_CFG: Record<
  InterbankTransferStatus,
  { label: string; variant: BadgeVariant }
> = {
  pending: { label: 'Pending', variant: 'warning' },
  processing: { label: 'Processing', variant: 'primary' },
  successful: { label: 'Successful', variant: 'success' },
  failed: { label: 'Failed', variant: 'error' },
  returned: { label: 'Returned', variant: 'warning' },
  reversed: { label: 'Reversed', variant: 'neutral' },
};

export function InterbankStatusBadge({ status }: { status: InterbankTransferStatus }) {
  const cfg = STATUS_CFG[status] ?? { label: status, variant: 'neutral' as BadgeVariant };
  return <Badge label={cfg.label} variant={cfg.variant} dot />;
}

export function InterbankStepBar({ step, total = 7 }: { step: number; total?: number }) {
  return (
    <View style={styles.stepWrap}>
      <View style={styles.stepTrack}>
        <View style={[styles.stepFill, { width: `${Math.min(100, Math.round((step / total) * 100))}%` }]} />
      </View>
      <Text style={styles.stepLabel}>
        Step {step} of {total}
      </Text>
    </View>
  );
}

export function InterbankDetailRow({
  label,
  value,
  valueColor,
  mono,
}: {
  label: string;
  value: string;
  valueColor?: string;
  mono?: boolean;
}) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text
        style={[
          styles.detailValue,
          valueColor ? { color: valueColor } : null,
          mono ? styles.mono : null,
        ]}
        numberOfLines={2}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: '#F5F3FF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
  bannerText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: '#4C1D95',
    fontWeight: '600',
  },
  stepWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  stepTrack: {
    flex: 1,
    height: 6,
    borderRadius: 999,
    backgroundColor: colors.surfaceSubtle,
    overflow: 'hidden',
  },
  stepFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: colors.primary,
  },
  stepLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingVertical: spacing.xs + 2,
    gap: spacing.md,
  },
  detailLabel: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  detailValue: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
    textAlign: 'right',
  },
  mono: {
    fontFamily: 'monospace',
    fontSize: 12,
  },
});
