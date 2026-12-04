import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'

import { AuthProvider } from './auth/AuthProvider'
import { ProtectedRoute } from './auth/ProtectedRoute'
import { AppLayout } from './components/layout/AppLayout'
import { CalendarioPage } from './pages/CalendarioPage'
import { EntregasPage } from './pages/EntregasPage'
import { LoginPage } from './pages/LoginPage'
import { MeuDiaPage } from './pages/MeuDiaPage'
import { PainelPage } from './pages/PainelPage'
import { RankingCorridaPage } from './pages/RankingCorridaPage'
import { RankingPage } from './pages/RankingPage'
import { RankingTvPage } from './pages/RankingTvPage'
import { UsuariosPage } from './pages/UsuariosPage'

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />

          {/* Tela cheia para a TV da sala de vendas (fora do menu). */}
          <Route
            path="/ranking/tv"
            element={
              <ProtectedRoute>
                <RankingTvPage />
              </ProtectedRoute>
            }
          />

          {/* Modo corrida: o ranking do mês como corrida, também em tela cheia. */}
          <Route
            path="/ranking/corrida"
            element={
              <ProtectedRoute>
                <RankingCorridaPage />
              </ProtectedRoute>
            }
          />

          <Route
            element={
              <ProtectedRoute>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route
              index
              element={
                <ProtectedRoute papeis={['vendedor', 'gerente', 'admin']}>
                  <MeuDiaPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="agenda"
              element={
                <ProtectedRoute papeis={['vendedor', 'gerente', 'admin']}>
                  <CalendarioPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="entregas"
              element={
                <ProtectedRoute papeis={['vendedor', 'gerente', 'admin', 'logistica']}>
                  <EntregasPage />
                </ProtectedRoute>
              }
            />
            {/* Endereço antigo da agenda. */}
            <Route path="calendario" element={<Navigate to="/agenda" replace />} />
            <Route
              path="ranking"
              element={
                <ProtectedRoute papeis={['vendedor', 'gerente', 'admin']}>
                  <RankingPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="painel"
              element={
                <ProtectedRoute papeis={['gerente', 'admin']}>
                  <PainelPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="usuarios"
              element={
                <ProtectedRoute papeis={['admin']}>
                  <UsuariosPage />
                </ProtectedRoute>
              }
            />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
