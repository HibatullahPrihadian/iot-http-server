import { useCallback, useEffect, useRef, useState } from 'react'
import { getSensorData, getPzemData, getRelayStatus } from './api.js'

const POLL_MS = 5000

// Polling data sensor + status relay tiap POLL_MS (default 5 detik).
// domain='listrik' -> pakai endpoint listrik (ikut sertakan baris data PZEM saja).
// pollMs -> override interval polling per pemakaian (mis. Listrik 2000 ms).
export function useSensorData({ filter = 'realtime', enabled = true, domain = 'hidroponik', pollMs = POLL_MS } = {}) {
  const [data, setData] = useState([])
  const [energy, setEnergy] = useState({ period: null, from: null, to: null })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  // `settled` = sudah pernah ada percobaan fetch yang selesai (sukses/gagal).
  // Dipakai UI untuk membedakan "belum sempat menghubungi server" dari
  // "server menjawab tapi tidak ada data" -> badge tidak tertahan di
  // "Menghubungkan..." saat InfluxDB kosong / perangkat offline.
  const [settled, setSettled] = useState(false)
  const timer = useRef(null)
  // Filter yang request-nya masih berjalan. Poll berikutnya dilewati agar
  // request tidak menumpuk saat server/jaringan lambat (penyebab halaman
  // terasa berat dan request saling menyusul).
  const inFlight = useRef(null)

  const fetchData = useCallback(async (currentFilter) => {
    if (inFlight.current === currentFilter) return
    inFlight.current = currentFilter
    try {
      const fetchFn = domain === 'listrik' ? getPzemData : getSensorData
      const res = await fetchFn(currentFilter)
      const rows = res?.data ?? res
      if (Array.isArray(rows)) {
        setData(rows)
        setError('')
      }
      // Energi periode dihitung backend dari data mentah (khusus domain listrik).
      if (res && typeof res === 'object' && 'energyPeriod' in res) {
        setEnergy({
          period: res.energyPeriod ?? null,
          from: res.energyFrom ?? null,
          to: res.energyTo ?? null,
        })
      }
    } catch (err) {
      setError(err.message)
    } finally {
      inFlight.current = null
      setLoading(false)
      setSettled(true)
    }
  }, [domain])

  useEffect(() => {
    if (!enabled) {
      // Offline/polling dimatikan: jangan biarkan skeleton "memuat" selamanya,
      // tapi juga jangan hapus data terakhir (dipakai sebagai penanda basi).
      setLoading(false)
      return undefined
    }
    setLoading(true)
    fetchData(filter)
    timer.current = setInterval(() => fetchData(filter), pollMs)
    return () => {
      if (timer.current) clearInterval(timer.current)
    }
  }, [filter, enabled, fetchData, pollMs])

  return { data, loading, error, energy, settled }
}

// Polling status relay 4 kanal tiap 5 detik.
// Status berasal dari InfluxDB (uplink terakhir ESP32), jadi bisa tertinggal
// beberapa detik dari aksi user. Karena itu perubahan lokal (optimistic) tidak
// boleh langsung ditimpa nilai lama: simpan "intent" per relay sampai server
// mengonfirmasi nilai itu, atau sampai timeout.
const RELAY_INTENT_MS = 15000

export function useRelayStatus({ enabled = true } = {}) {
  const [relays, setRelays] = useState({
    relay_1: 'OFF',
    relay_2: 'OFF',
    relay_3: 'OFF',
    relay_4: 'OFF',
  })
  // Keinginan terakhir user dari server (persisten, dipakai restore mati
  // lampu). Bila berbeda dari aktual -> perangkat sedang memulihkan.
  const [desired, setDesired] = useState(null)
  const [loading, setLoading] = useState(true)
  const timer = useRef(null)
  const intent = useRef({}) // { relay_n: { value, until } }

  const fetchRelay = useCallback(async () => {
    try {
      const res = await getRelayStatus()
      if (!res?.success || !res.data) return

      if (res.desired) setDesired(res.desired)
      const now = Date.now()
      const next = {}
      for (const key of ['relay_1', 'relay_2', 'relay_3', 'relay_4']) {
        const serverValue = res.data[key]
        const pending = intent.current[key]
        if (pending && pending.until > now && serverValue !== pending.value) {
          // Server belum menyusul aksi user -> pertahankan nilai lokal.
          next[key] = pending.value
        } else {
          // Server sudah cocok atau intent kedaluwarsa -> pakai nilai server.
          if (pending) delete intent.current[key]
          next[key] = serverValue
        }
      }
      setRelays(next)
    } catch {
      // Diamkan; badge relay tetap nilai terakhir.
    } finally {
      setLoading(false)
    }
  }, [])

  // Set status relay secara optimistic + catat intent agar tidak ditimpa poll lama.
  const setRelay = useCallback((idRelay, status) => {
    const key = `relay_${idRelay}`
    intent.current[key] = { value: status, until: Date.now() + RELAY_INTENT_MS }
    setRelays((prev) => ({ ...prev, [key]: status }))
  }, [])

  useEffect(() => {
    if (!enabled) return undefined
    fetchRelay()
    timer.current = setInterval(fetchRelay, POLL_MS)
    return () => {
      if (timer.current) clearInterval(timer.current)
    }
  }, [enabled, fetchRelay])

  return { relays, desired, setRelay, loading, refresh: fetchRelay }
}
