import { useRef } from 'react'
import { Modal, View } from 'react-native'
import { CameraView, useCameraPermissions } from 'expo-camera'
import { Btn, T, usePrefs } from '../ui'

/** Full-screen QR scanner. Calls onResult once with the code text. */
export function QrScanner({ visible, onResult, onCancel }: { visible: boolean; onResult: (data: string) => void; onCancel: () => void }) {
  const { p } = usePrefs()
  const [perm, request] = useCameraPermissions()
  const done = useRef(false)
  if (!visible) return null
  done.current = false
  return (
    <Modal visible animationType="slide" onRequestClose={onCancel}>
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        {perm?.granted ? (
          <CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={(r) => { if (done.current) return; done.current = true; onResult(r.data) }} />
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16, backgroundColor: p.paper }}>
            <T bold size={22}>Camera needed</T>
            <T color={p.inkSoft} style={{ textAlign: 'center' }}>Allow the camera to scan the QR code on the elder's phone.</T>
            <Btn title="Allow camera" onPress={request} />
          </View>
        )}
        <View style={{ position: 'absolute', left: 20, right: 20, bottom: 40, gap: 12 }}>
          <View style={{ backgroundColor: 'rgba(0,0,0,.6)', borderRadius: 14, padding: 12 }}><T bold color="#fff" style={{ textAlign: 'center' }}>Point at the CareCadence QR code</T></View>
          <Btn title="Cancel" kind="quiet" onPress={onCancel} />
        </View>
      </View>
    </Modal>
  )
}
