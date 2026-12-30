//! Mémoire libérée, rendue au système.

/// La glibc garde pour elle la mémoire d'un gros calcul oublié, et le suivant, mené par un autre fil, en prend de la neuve : sans cet appel,
/// chaque recalcul s'ajoute aux précédents. À n'appeler qu'après avoir beaucoup libéré.
#[cfg(all(target_os = "linux", target_env = "gnu"))]
#[allow(unsafe_code)] // seul appel au système de l'application ; `malloc_trim` accepte d'être appelée de n'importe quel fil, à tout moment
pub fn rendre() {
    unsafe extern "C" {
        safe fn malloc_trim(garder: usize) -> std::ffi::c_int;
    }
    malloc_trim(0);
}

/// Ailleurs, l'allocateur s'en charge à sa façon.
#[cfg(not(all(target_os = "linux", target_env = "gnu")))]
pub fn rendre() {}
