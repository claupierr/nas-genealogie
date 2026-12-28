//! Bases SQLite : l'arbre (`arbre`, reconstruit depuis les .ged) et les choix de l'utilisateur (`choix`, jamais recalculables).
//!
//! Les deux fichiers sont séparés pour qu'un rafraîchissement ne puisse rien effacer des choix. Journal classique (`journal_mode=DELETE`) :
//! hors écriture, un fichier est toujours cohérent et le miroir du mardi peut le copier tel quel.

pub mod arbre;
pub mod bascule;
pub mod choix;
//pub mod consultation;
//pub mod fiche;
pub mod graphe;
pub mod referentiels;
pub mod session;
