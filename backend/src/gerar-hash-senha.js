// Corre isto DENTRO da pasta do teu projecto backend (onde já tens bcryptjs instalado):
//   node gerar-hash-senha.js
//
// Depois copia o hash impresso e usa no UPDATE SQL.

const bcrypt = require('bcryptjs');

const novaSenha = 'Winona@2026'; // <-- muda para a senha que quiseres

const hash = bcrypt.hashSync(novaSenha, 10);

console.log('Senha:  ', novaSenha);
console.log('Hash:   ', hash);
console.log('Confere:', bcrypt.compareSync(novaSenha, hash));
