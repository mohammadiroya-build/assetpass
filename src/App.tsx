import { Route, Routes } from 'react-router-dom'
import Shell from './components/Shell'
import { WalletProvider } from './lib/wallet'
import { useToast } from './lib/toast'
import Dashboard from './pages/Dashboard'
import Assets from './pages/Assets'
import TestingLibrary from './pages/TestingLibrary'
import AssetDetail from './pages/AssetDetail'
import Marketplace from './pages/Marketplace'
import Insurance from './pages/Insurance'
import Verifier from './pages/Verifier'
import Admin from './pages/Admin'
import Inspect from './pages/Inspect'
import Deploy from './pages/Deploy'
import NotFound from './pages/NotFound'

export default function App() {
  const notify = useToast()
  return (
    <WalletProvider notify={notify}>
      <Shell>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/assets" element={<Assets />} />
          <Route path="/testing-library" element={<TestingLibrary />} />
          <Route path="/assets/:assetId" element={<AssetDetail />} />
          <Route path="/marketplace" element={<Marketplace />} />
          <Route path="/insurance" element={<Insurance />} />
          <Route path="/verifier" element={<Verifier />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/deploy" element={<Deploy />} />
          <Route path="/inspect" element={<Inspect />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Shell>
    </WalletProvider>
  )
}
