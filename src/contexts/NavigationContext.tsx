import React, { createContext, useContext, useState } from 'react';

interface NavigationContextValue {
  isSidebarOpen: boolean;
  openSidebar: () => void;
  closeSidebar: () => void;
  isCartOpen: boolean;
  openCart: () => void;
  closeCart: () => void;
  isConciergeOpen: boolean;
  openConcierge: () => void;
  closeConcierge: () => void;
}

const NavigationContext = createContext<NavigationContextValue | undefined>(undefined);

export const NavigationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isSidebarOpen, setSidebarOpen] = useState(false);
  const [isCartOpen, setCartOpen] = useState(false);
  const [isConciergeOpen, setConciergeOpen] = useState(false);

  return (
    <NavigationContext.Provider
      value={{
        isSidebarOpen,
        openSidebar: () => setSidebarOpen(true),
        closeSidebar: () => setSidebarOpen(false),
        isCartOpen,
        openCart: () => setCartOpen(true),
        closeCart: () => setCartOpen(false),
        isConciergeOpen,
        openConcierge: () => setConciergeOpen(true),
        closeConcierge: () => setConciergeOpen(false),
      }}
    >
      {children}
    </NavigationContext.Provider>
  );
};

export function useNavigation() {
  const ctx = useContext(NavigationContext);
  if (!ctx) throw new Error('useNavigation must be used within a NavigationProvider');
  return ctx;
}
