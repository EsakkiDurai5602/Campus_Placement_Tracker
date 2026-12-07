import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { mobileApiRequest, MobileApiError } from '../../services/apiClient';
import type {
  InterviewRound,
  MobileApplication,
  OfferRecord,
  Role
} from '../../types/domain';

interface ApplicationWorkflowModalProps {
  visible: boolean;
  application: MobileApplication | null;
  role: Role | undefined;
  idToken: string | null;
  onClose: () => void;
  onUpdated: () => Promise<void>;
}

export function ApplicationWorkflowModal({
  visible,
  application,
  role,
  idToken,
  onClose,
  onUpdated
}: ApplicationWorkflowModalProps) {
  const [rounds, setRounds] = useState<InterviewRound[]>([]);
  const [offer, setOffer] = useState<OfferRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [roundNumber, setRoundNumber] = useState('1');
  const [roundTitle, setRoundTitle] = useState('Technical Interview 1');
  const [mode, setMode] = useState<'ONLINE' | 'IN_PERSON'>('ONLINE');
  const [meetingLink, setMeetingLink] = useState('https://meet.google.com/placetrack-round');

  const [packageLpa, setPackageLpa] = useState('12');
  const [joiningDate, setJoiningDate] = useState('2027-07-01');
  const [offerNotes, setOfferNotes] = useState('Full-time offer letter issued via PlaceTrack.');

  const isStaff = role === 'RECRUITER' || role === 'TPO';

  const loadDetails = useCallback(async () => {
    if (!visible || !application || !idToken || application.localSyncState === 'PENDING_SYNC') {
      setRounds([]);
      setOffer(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const roundsRes = await mobileApiRequest<InterviewRound[]>(
        `/applications/${application.applicationId}/rounds`,
        { token: idToken }
      );
      setRounds(roundsRes.data);
      if (application.status === 'OFFERED') {
        const offerRes = await mobileApiRequest<OfferRecord>(
          `/applications/${application.applicationId}/offer`,
          { token: idToken }
        ).catch(() => null);
        setOffer(offerRes?.data ?? null);
      } else {
        setOffer(null);
      }
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Unable to load round details.');
    } finally {
      setLoading(false);
    }
  }, [visible, application, idToken]);

  useEffect(() => {
    setMessage(null);
    setError(null);
    void loadDetails();
  }, [loadDetails]);

  const handleScheduleRound = async () => {
    if (!idToken || !application) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await mobileApiRequest(`/applications/${application.applicationId}/rounds`, {
        method: 'POST',
        token: idToken,
        body: {
          roundNumber: Number(roundNumber) || 1,
          title: roundTitle.trim() || 'Interview Round',
          scheduledAt: new Date(Date.now() + 86400_000).toISOString(),
          mode,
          ...(meetingLink.trim() ? { meetingLinkOrVenue: meetingLink.trim() } : {})
        }
      });
      setMessage(`Scheduled Round ${roundNumber}.`);
      await loadDetails();
      await onUpdated();
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Failed to schedule round.');
    } finally {
      setBusy(false);
    }
  };

  const handleScoreRound = async (roundId: string, outcome: 'PASSED' | 'FAILED') => {
    if (!idToken || !application) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await mobileApiRequest(`/applications/${application.applicationId}/rounds/${roundId}`, {
        method: 'PATCH',
        token: idToken,
        body: { outcome }
      });
      setMessage(`Marked round as ${outcome}.`);
      await loadDetails();
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Failed to score round.');
    } finally {
      setBusy(false);
    }
  };

  const handleIssueOffer = async () => {
    if (!idToken || !application) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await mobileApiRequest(`/applications/${application.applicationId}/offer`, {
        method: 'POST',
        token: idToken,
        body: {
          packageLpa: Number(packageLpa) || 10,
          joiningDate: joiningDate.trim() || '2027-07-01',
          ...(offerNotes.trim() ? { notes: offerNotes.trim() } : {})
        }
      });
      setMessage('Official offer issued.');
      await loadDetails();
      await onUpdated();
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Failed to issue offer.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.flex}>
              <Text style={styles.title} numberOfLines={1}>
                {isStaff
                  ? application?.studentName ?? 'Candidate Workflow'
                  : application?.companyName ?? 'Application Details'}
              </Text>
              <Text style={styles.sub} numberOfLines={1}>
                Status: {application?.status.replace(/_/g, ' ')}
              </Text>
            </View>
            <Pressable style={styles.closeBtn} onPress={onClose}>
              <Ionicons name="close" size={20} color="#334155" />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            {message && <Text style={styles.okMsg}>{message}</Text>}
            {error && <Text style={styles.errMsg}>{error}</Text>}

            {loading ? (
              <ActivityIndicator color="#4f46e5" style={{ marginVertical: 20 }} />
            ) : (
              <>
                {offer && (
                  <View style={styles.offerBox}>
                    <View style={styles.rowGap}>
                      <Ionicons name="trophy" size={16} color="#047857" />
                      <Text style={styles.offerHeading}>Official Offer Letter</Text>
                    </View>
                    <Text style={styles.offerMeta}>
                      Package: {offer.packageLpa} LPA • Joining: {offer.joiningDate}
                    </Text>
                    {offer.notes && <Text style={styles.offerNotes}>{offer.notes}</Text>}
                  </View>
                )}

                <Text style={styles.sectionHeading}>Interview Rounds ({rounds.length})</Text>
                {rounds.length === 0 ? (
                  <Text style={styles.emptyText}>No interview rounds scheduled yet.</Text>
                ) : (
                  rounds.map((r) => (
                    <View key={r.roundId} style={styles.roundCard}>
                      <View style={styles.rowBetween}>
                        <Text style={styles.roundTitle}>
                          Round {r.roundNumber}: {r.title}
                        </Text>
                        <Text style={styles.roundOutcome}>{r.outcome}</Text>
                      </View>
                      <Text style={styles.roundMeta}>
                        {r.mode} • {new Date(r.scheduledAt).toLocaleString()}
                      </Text>
                      {r.meetingLinkOrVenue && (
                        <Text style={styles.roundLink}>{r.meetingLinkOrVenue}</Text>
                      )}
                      {isStaff && r.outcome === 'SCHEDULED' && (
                        <View style={styles.scoreRow}>
                          <Pressable
                            style={styles.passBtn}
                            onPress={() => void handleScoreRound(r.roundId, 'PASSED')}
                            disabled={busy}
                          >
                            <Text style={styles.passBtnText}>Mark Passed</Text>
                          </Pressable>
                          <Pressable
                            style={styles.failBtn}
                            onPress={() => void handleScoreRound(r.roundId, 'FAILED')}
                            disabled={busy}
                          >
                            <Text style={styles.failBtnText}>Mark Failed</Text>
                          </Pressable>
                        </View>
                      )}
                    </View>
                  ))
                )}

                {isStaff && application && (
                  <>
                    <View style={styles.formSection}>
                      <Text style={styles.sectionHeading}>Schedule Interview Round</Text>
                      <View style={styles.rowGap}>
                        <TextInput
                          style={[styles.input, { width: 64 }]}
                          value={roundNumber}
                          onChangeText={setRoundNumber}
                          keyboardType="number-pad"
                          placeholder="#"
                        />
                        <TextInput
                          style={[styles.input, styles.flex]}
                          value={roundTitle}
                          onChangeText={setRoundTitle}
                          placeholder="Round Title"
                        />
                      </View>
                      <View style={styles.modeRow}>
                        {(['ONLINE', 'IN_PERSON'] as const).map((m) => (
                          <Pressable
                            key={m}
                            style={[styles.modeChip, mode === m && styles.modeChipActive]}
                            onPress={() => setMode(m)}
                          >
                            <Text style={[styles.modeText, mode === m && styles.modeTextActive]}>
                              {m}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                      <TextInput
                        style={styles.input}
                        value={meetingLink}
                        onChangeText={setMeetingLink}
                        placeholder="Meeting Link or Venue"
                      />
                      <Pressable
                        style={styles.primaryBtn}
                        onPress={() => void handleScheduleRound()}
                        disabled={busy}
                      >
                        <Text style={styles.primaryBtnText}>Schedule Round</Text>
                      </Pressable>
                    </View>

                    {(application.status === 'SHORTLISTED' ||
                      application.status === 'INTERVIEW_SCHEDULED' ||
                      application.status === 'SELECTED') && (
                      <View style={styles.formSection}>
                        <Text style={styles.sectionHeading}>Issue Final Offer</Text>
                        <View style={styles.rowGap}>
                          <TextInput
                            style={[styles.input, styles.flex]}
                            value={packageLpa}
                            onChangeText={setPackageLpa}
                            keyboardType="decimal-pad"
                            placeholder="Package LPA"
                          />
                          <TextInput
                            style={[styles.input, styles.flex]}
                            value={joiningDate}
                            onChangeText={setJoiningDate}
                            placeholder="YYYY-MM-DD"
                          />
                        </View>
                        <TextInput
                          style={styles.input}
                          value={offerNotes}
                          onChangeText={setOfferNotes}
                          placeholder="Offer Notes"
                        />
                        <Pressable
                          style={[styles.primaryBtn, { backgroundColor: '#059669' }]}
                          onPress={() => void handleIssueOffer()}
                          disabled={busy}
                        >
                          <Text style={styles.primaryBtnText}>Issue Offer Letter</Text>
                        </Pressable>
                      </View>
                    )}
                  </>
                )}
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end'
  },
  sheet: {
    maxHeight: '88%',
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 18
  },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    paddingBottom: 12,
    marginBottom: 12
  },
  title: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  sub: { fontSize: 12, fontWeight: '600', color: '#4338ca', marginTop: 2 },
  closeBtn: { padding: 6, borderRadius: 8, backgroundColor: '#f1f5f9' },
  okMsg: { fontSize: 12, fontWeight: '700', color: '#047857', marginBottom: 8 },
  errMsg: { fontSize: 12, fontWeight: '700', color: '#be123c', marginBottom: 8 },
  offerBox: {
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#6ee7b7',
    borderRadius: 12,
    padding: 12,
    marginBottom: 14
  },
  offerHeading: { fontSize: 14, fontWeight: '800', color: '#065f46' },
  offerMeta: { fontSize: 12, fontWeight: '700', color: '#047857', marginTop: 4 },
  offerNotes: { fontSize: 12, color: '#064e3b', marginTop: 4 },
  sectionHeading: { fontSize: 13, fontWeight: '800', color: '#0f172a', marginBottom: 8 },
  emptyText: { fontSize: 12, color: '#64748b', marginBottom: 12 },
  roundCard: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    padding: 10,
    marginBottom: 8
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  roundTitle: { fontSize: 13, fontWeight: '700', color: '#0f172a', flex: 1 },
  roundOutcome: {
    fontSize: 10,
    fontWeight: '800',
    color: '#3730a3',
    backgroundColor: '#e0e7ff',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 99
  },
  roundMeta: { fontSize: 11, color: '#64748b', marginTop: 3 },
  roundLink: { fontSize: 11, fontWeight: '600', color: '#4338ca', marginTop: 3 },
  scoreRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  passBtn: {
    flex: 1,
    backgroundColor: '#dcfce7',
    paddingVertical: 7,
    borderRadius: 8,
    alignItems: 'center'
  },
  passBtnText: { fontSize: 11, fontWeight: '700', color: '#15803d' },
  failBtn: {
    flex: 1,
    backgroundColor: '#ffe4e6',
    paddingVertical: 7,
    borderRadius: 8,
    alignItems: 'center'
  },
  failBtnText: { fontSize: 11, fontWeight: '700', color: '#be123c' },
  formSection: {
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    marginTop: 12,
    paddingTop: 12
  },
  input: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    color: '#0f172a',
    marginBottom: 8
  },
  modeRow: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  modeChip: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    alignItems: 'center'
  },
  modeChipActive: { backgroundColor: '#4f46e5', borderColor: '#4f46e5' },
  modeText: { fontSize: 11, fontWeight: '700', color: '#475569' },
  modeTextActive: { color: '#ffffff' },
  primaryBtn: {
    backgroundColor: '#4f46e5',
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: 'center',
    marginBottom: 4
  },
  primaryBtnText: { fontSize: 13, fontWeight: '700', color: '#ffffff' }
});
