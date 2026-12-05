import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Grid, Heart, Home, ShoppingBag, User } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useCart } from '../contexts/CartContext';
import { useNavigation } from '../contexts/NavigationContext';
import { useWishlist } from '../contexts/WishlistContext';

export const MobileBottomNav: React.FC = () => {
  const location = useLocation();
  const { items } = useCart();
  const { openCart } = useNavigation();
  const { user } = useAuth();
  const { wishlist } = useWishlist();

  if (location.pathname.startsWith('/product/') || location.pathname.startsWith('/checkout')) {
    return null;
  }

  const totalItems = items.reduce((sum, i) => sum + i.quantity, 0);
  const isHome = location.pathname === '/';
  const isShop =
    location.pathname.startsWith('/shop') || location.pathname.startsWith('/category');
  const isWishlist = location.pathname === '/wishlist';
  const isAccount =
    location.pathname === '/profile' || location.pathname === '/login';

  return (
    <nav
      aria-label="Mobile quick navigation"
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-gold-light/80 shadow-[0_-4px_20px_rgba(74,14,14,0.06)]"
    >
      <div className="grid grid-cols-5 h-14 items-center">
        <Link
          to="/"
          className={`h-full flex flex-col items-center justify-center gap-0.5 transition-colors ${
            isHome ? 'text-burgundy' : 'text-stone-500 hover:text-burgundy'
          }`}
        >
          <Home className={`w-5 h-5 ${isHome ? 'text-burgundy stroke-[2.5]' : ''}`} />
          <span className={`text-[10px] tracking-tight ${isHome ? 'font-black' : 'font-medium'}`}>
            Home
          </span>
        </Link>

        <Link
          to="/shop"
          className={`h-full flex flex-col items-center justify-center gap-0.5 transition-colors ${
            isShop ? 'text-burgundy' : 'text-stone-500 hover:text-burgundy'
          }`}
        >
          <Grid className={`w-5 h-5 ${isShop ? 'text-burgundy stroke-[2.5]' : ''}`} />
          <span className={`text-[10px] tracking-tight ${isShop ? 'font-black' : 'font-medium'}`}>
            Shop
          </span>
        </Link>

        <button
          type="button"
          onClick={openCart}
          className="h-full flex flex-col items-center justify-center gap-0.5 text-stone-600 hover:text-burgundy transition-colors relative"
          aria-label={`Open cart with ${totalItems} items`}
        >
          <div className="relative">
            <ShoppingBag className="w-5 h-5" />
            {totalItems > 0 && (
              <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 bg-gold text-burgundy font-black text-[9px] rounded-full flex items-center justify-center border border-white">
                {totalItems}
              </span>
            )}
          </div>
          <span className="text-[10px] font-medium tracking-tight">Bag</span>
        </button>

        <Link
          to="/wishlist"
          className={`h-full flex flex-col items-center justify-center gap-0.5 transition-colors relative ${
            isWishlist ? 'text-burgundy' : 'text-stone-500 hover:text-burgundy'
          }`}
        >
          <div className="relative">
            <Heart className={`w-5 h-5 ${isWishlist ? 'fill-current text-burgundy' : ''}`} />
            {wishlist.length > 0 && (
              <span className="absolute -top-1 -right-1.5 w-2 h-2 bg-gold rounded-full border border-white" />
            )}
          </div>
          <span
            className={`text-[10px] tracking-tight ${isWishlist ? 'font-black' : 'font-medium'}`}
          >
            Saved
          </span>
        </Link>

        <Link
          to={user ? '/profile' : '/login'}
          className={`h-full flex flex-col items-center justify-center gap-0.5 transition-colors ${
            isAccount ? 'text-burgundy' : 'text-stone-500 hover:text-burgundy'
          }`}
        >
          <User className={`w-5 h-5 ${isAccount ? 'text-burgundy stroke-[2.5]' : ''}`} />
          <span
            className={`text-[10px] tracking-tight ${isAccount ? 'font-black' : 'font-medium'}`}
          >
            {user ? 'Profile' : 'Sign In'}
          </span>
        </Link>
      </div>
    </nav>
  );
};
