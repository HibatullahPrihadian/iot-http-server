import { useState } from 'react'
import { kontrolRelay } from './api.js'
import { useToast } from './Toast.jsx'
import { usePwaStatus } from '../../components/PwaStatus.jsx'
import { useRelayStatus } from './useSensorData.js'
import { useSettings } from '../../settings/SettingsProvider.jsx'

// Panel 4 relay: tombol toggle ON/OFF + sinkron status dari server.
export default function RelayPanel() {
  const toast = useToast()
  const { online } = usePwaStatus()
  const { settings } = useSettings()
  // Saat offline polling dihentikan: request pasti gagal dan status relay
  // hanya akan menampilkan nilai lama seolah masih berlaku.
  const { relays, desired, setRelay } = useRelayStatus({ enabled: online })
  const [busyId, setBusyId] = useState(null)
  const labels = settings.device.relayLabels

  async function toggle(idRelay) {
    const current = relays[`relay_${idRelay}`]
    const next = current === 'ON' ? 'OFF' : 'ON'
    setBusyId(idRelay)
    try {
      const res = await kontrolRelay(idRelay, next)
      if (res.success) {
        setRelay(idRelay, next)
        toast.success(`${labels[idRelay - 1] || `Relay ${idRelay}`} set to ${next}`)
      } else {
        toast.error(res.message)
      }
    } catch {
      toast.error('Gagal menghubungi server.')
    } finally {
      setBusyId(null)
    }
  }

  // Relay yang aktualnya beda dari keinginan terakhir user -> perangkat
  // sedang memulihkan (mis. habis mati lampu). Tampilkan agar user tidak
  // mengira perintahnya hilang.
  const restoring = (idRelay) => {
    if (!desired) return false
    const key = `relay_${idRelay}`
    return desired[key] && relays[key] !== desired[key]
  }

  return (
    <div className="glass-panel p-6 max-w-[1240px] mx-auto">
      <div className="flex flex-col items-center w-full">
        <p className="mb-4 font-semibold text-text-low text-xs uppercase tracking-[0.5px]">
          Kontrol Relay Sistem
        </p>
        <div className="flex flex-wrap gap-4 justify-center w-full">
          {[1, 2, 3, 4].map((id) => {
            const status = relays[`relay_${id}`] || 'OFF'
            const on = status === 'ON'
            const isRestoring = restoring(id)
            return (
              <div key={id} className="card-sub p-5 w-[200px] text-center">
                <h4 className="mb-4 text-[#e5e5ea] font-medium">
                  {labels[id - 1] || `Relay ${id}`}
                </h4>
                <button
                  type="button"
                  onClick={() => toggle(id)}
                  disabled={busyId === id || !online}
                  title={online ? undefined : 'Offline — perintah tidak dapat dikirim'}
                  className={`btn-ios w-full py-3 text-white disabled:opacity-60 ${
                    on ? 'bg-ios-green hover:shadow-glow-green' : 'bg-ios-blue hover:shadow-glow-blue'
                  }`}
                >
                  {busyId === id ? 'Updating...' : status}
                </button>
                {isRestoring && (
                  <p className="mt-2 text-xs text-amber-300">
                    Memulihkan ke {desired[`relay_${id}`]}…
                  </p>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
