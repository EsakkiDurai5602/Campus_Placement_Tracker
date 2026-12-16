import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMobileAuth } from '../../src/auth/MobileAuthContext';
import { OfflineBanner } from '../../src/components/OfflineBanner';
import { mobileApiRequest, MobileApiError, mobileUploadMultipart } from '../../src/services/apiClient';
import {
  resolvePickedDocumentFile,
  validatePickedDocumentSize
} from '../../src/features/documents/uploadUtils';
import { queueOfflineApplication } from '../../src/sync/syncEngine';
import type { PlacementDrive } from '../../src/types/domain';

export default function MobileDriveDetailScreen() {
  const { driveId } = useLocalSearchParams<{ driveId: string }>();
  const { user, idToken, isOnline, store } = useMobileAuth();
  const router = useRouter();
  const [drive, setDrive] = useState<PlacementDrive | null>(null);
  const [coverNote, setCoverNote] = useState('');
  const [resumeDocId, setResumeDocId] = useState<string | undefined>(undefined);
  const [resumeName, setResumeName] = useState<string | null>(null);
  const [uploadingResume, setUploadingResume] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!user || !driveId) return;
    (async () => {
      const cached = (await store.getCachedDrives(user.userId)).find((d) => d.driveId === driveId);
      if (cached) setDrive(cached);
      if (isOnline && idToken) {
        try {
          const res = await mobileApiRequest<PlacementDrive>(`/drives/${driveId}`, { token: idToken });
          setDrive(res.data);
        } catch {
          // Keep cached copy if offline/transient failure
        }
      }
    })();
  }, [user, driveId, isOnline, idToken, store]);

  const handleUploadResume = async () => {
    if (!isOnline || !idToken) {
      setMessage('Resume upload requires an active internet connection.');
      return;
    }
    setMessage(null);
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/jpeg', 'image/png'],
        copyToCacheDirectory: true
      });
      if (picked.canceled || !picked.assets[0]) return;
      const asset = picked.assets[0];
      const sizeError = validatePickedDocumentSize(asset.size);
      if (sizeError) {
        setMessage(sizeError);
        return;
      }
      setUploadingResume(true);
      const resolvedFile = resolvePickedDocumentFile(asset);
      const formData = new FormData();
      formData.append('purpose', 'RESUME');
      if (resolvedFile.kind === 'web-file') {
        formData.append('file', resolvedFile.file);
      } else {
        formData.append('file', {
          uri: resolvedFile.uri,
          name: resolvedFile.name,
          type: resolvedFile.type
        } as unknown as Blob);
      }
      const uploaded = await mobileUploadMultipart<{ documentId: string; filename: string }>(
        '/documents/upload',
        formData,
        idToken
      );
      setResumeDocId(uploaded.data.documentId);
      setResumeName(uploaded.data.filename);
      setMessage(`Attached resume: ${uploaded.data.filename}`);
    } catch (err) {
      setMessage(
        err instanceof MobileApiError || err instanceof Error
          ? err.message
          : 'Resume upload failed.'
      );
    } finally {
      setUploadingResume(false);
    }
  };

  const handleApply = async () => {
    if (!user || !drive) return;
    setMessage(null);
    setSubmitting(true);

    try {
      if (isOnline && idToken) {
        try {
          await mobileApiRequest(`/drives/${drive.driveId}/applications`, {
            method: 'POST',
            token: idToken,
            body: {
              ...(resumeDocId ? { resumeDocId } : {}),
              ...(coverNote.trim() ? { coverNote: coverNote.trim() } : {})
            }
          });
          router.replace('/(tabs)/applications');
          return;
        } catch (err) {
          if (err instanceof MobileApiError && err.statusCode >= 400 && err.statusCode < 500) {
            setMessage(err.message);
            return;
          }
        }
      }

      await queueOfflineApplication({
        actorUserId: user.userId,
        drive,
        coverNote: coverNote.trim() || undefined,
        resumeDocId,
        store
      });
      setMessage('Saved offline as PENDING_SYNC. It will automatically sync when online.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Unable to queue offline application.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <Pressable style={styles.backBtn} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={18} color="#334155" />
          <Text style={styles.backText}>Back to Drives</Text>
        </Pressable>

        <OfflineBanner />

        {!drive ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator color="#4f46e5" size="large" />
            <Text style={styles.loadingText}>Loading placement drive...</Text>
          </View>
        ) : (
          <View style={styles.card}>
            <View style={styles.headerRow}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{drive.companyName.slice(0, 2).toUpperCase()}</Text>
              </View>
              <View style={styles.headerInfo}>
                <Text style={styles.company}>{drive.companyName}</Text>
                <Text style={styles.role}>{drive.roleTitle}</Text>
              </View>
            </View>

            <Text style={styles.desc}>{drive.description}</Text>

            <View style={styles.criteriaBox}>
              <View style={styles.criteriaItem}>
                <Ionicons name="school-outline" size={16} color="#4f46e5" />
                <Text style={styles.criteriaText}>Min CGPA: {drive.eligibility.minCgpa}</Text>
              </View>
              <View style={styles.criteriaItem}>
                <Ionicons name="layers-outline" size={16} color="#4f46e5" />
                <Text style={styles.criteriaText}>
                  Departments: {drive.eligibility.allowedDepartments.join(', ')}
                </Text>
              </View>
              <View style={styles.criteriaItem}>
                <Ionicons name="location-outline" size={16} color="#4f46e5" />
                <Text style={styles.criteriaText}>Locations: {drive.locations.join(', ')}</Text>
              </View>
              <View style={styles.criteriaItem}>
                <Ionicons name="calendar-outline" size={16} color="#4f46e5" />
                <Text style={styles.criteriaText}>
                  Deadline: {new Date(drive.closeAt).toLocaleDateString()}
                </Text>
              </View>
            </View>

            {user?.role === 'STUDENT' && (
              <>
                <Pressable
                  style={({ pressed }) => [styles.uploadBtn, pressed && styles.pressed]}
                  onPress={handleUploadResume}
                  disabled={uploadingResume}
                >
                  {uploadingResume ? (
                    <ActivityIndicator color="#4338ca" size="small" />
                  ) : (
                    <>
                      <Ionicons name="document-attach-outline" size={18} color="#4338ca" />
                      <Text style={styles.uploadBtnText}>
                        {resumeName ? `Attached: ${resumeName}` : 'Attach Resume (PDF/JPG/PNG)'}
                      </Text>
                    </>
                  )}
                </Pressable>
                <Text style={styles.label}>Optional Cover Note</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Highlight relevant skills or project links..."
                  placeholderTextColor="#94a3b8"
                  multiline
                  numberOfLines={3}
                  value={coverNote}
                  onChangeText={setCoverNote}
                />
                <Pressable
                  style={({ pressed }) => [styles.btn, pressed && styles.pressed]}
                  onPress={handleApply}
                  disabled={submitting}
                >
                  {submitting ? (
                    <ActivityIndicator color="#ffffff" size="small" />
                  ) : (
                    <>
                      <Ionicons
                        name={isOnline ? 'paper-plane-outline' : 'cloud-upload-outline'}
                        size={18}
                        color="#ffffff"
                      />
                      <Text style={styles.btnText}>
                        {isOnline ? 'Apply Now' : 'Queue Application Offline'}
                      </Text>
                    </>
                  )}
                </Pressable>
              </>
            )}

            {message && (
              <View style={styles.msgBox}>
                <Ionicons name="information-circle-outline" size={18} color="#92400e" />
                <Text style={styles.msgText}>{message}</Text>
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f1f5f9' },
  container: { padding: 16 },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 12 },
  backText: { fontSize: 14, fontWeight: '700', color: '#334155' },
  loadingBox: { alignItems: 'center', paddingVertical: 48, gap: 10 },
  loadingText: { fontSize: 13, color: '#64748b' },
  card: {
    backgroundColor: '#ffffff',
    padding: 18,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#e2e8f0'
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: '#eef2ff',
    alignItems: 'center',
    justifyContent: 'center'
  },
  avatarText: { fontSize: 16, fontWeight: '800', color: '#4338ca' },
  headerInfo: { flex: 1 },
  company: { fontSize: 19, fontWeight: '800', color: '#0f172a' },
  role: { fontSize: 14, fontWeight: '600', color: '#4338ca', marginTop: 2 },
  desc: { fontSize: 14, color: '#334155', lineHeight: 20, marginTop: 14 },
  criteriaBox: {
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    padding: 12,
    gap: 8,
    marginTop: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0'
  },
  criteriaItem: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  criteriaText: { fontSize: 13, color: '#1e293b', fontWeight: '500', flex: 1 },
  label: { fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 6 },
  input: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 12,
    padding: 12,
    minHeight: 74,
    textAlignVertical: 'top',
    marginBottom: 14,
    fontSize: 14,
    color: '#0f172a'
  },
  uploadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#eef2ff',
    borderWidth: 1,
    borderColor: '#c7d2fe',
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 12,
    marginBottom: 14
  },
  uploadBtnText: { color: '#4338ca', fontWeight: '700', fontSize: 13 },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#4f46e5',
    paddingVertical: 14,
    borderRadius: 12
  },
  pressed: { opacity: 0.88 },
  btnText: { color: '#ffffff', fontWeight: '700', fontSize: 15 },
  msgBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
    backgroundColor: '#fef3c7',
    borderWidth: 1,
    borderColor: '#fde68a',
    padding: 12,
    borderRadius: 12
  },
  msgText: { flex: 1, fontSize: 13, color: '#92400e', fontWeight: '500' }
});
