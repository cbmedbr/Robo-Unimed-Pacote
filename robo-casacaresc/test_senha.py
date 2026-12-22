# -*- coding: utf-8 -*-
"""Testes da leitura de senha/validade (sem navegador): python -m unittest test_senha"""
import unittest
import robo

TELA = """Dados da Autorização
Data da Autorização: 17/11/2026
Senha: AB12CD34
Validade: 17/01/2027
Nº Guia Operadora: 555666777
Numeração da Guia e Identificação do Beneficiário
Nº Guia Prestador: 12345678
"""


class SenhaTest(unittest.TestCase):
    def test_le_senha_e_validade(self):
        self.assertEqual(robo.extrair_senha_validade(TELA, "12345678"), ("AB12CD34", "2027-01-17"))

    def test_guia_de_outro_numero_nao_vale(self):
        self.assertEqual(robo.extrair_senha_validade(TELA, "99999999"), (None, None))

    def test_sem_secao_ou_sem_senha(self):
        self.assertEqual(robo.extrair_senha_validade("nada aqui", None), (None, None))
        self.assertEqual(robo.extrair_senha_validade("Dados da Autorização\nSenha: -\nValidade: 01/02/2027", None), (None, "2027-02-01"))


if __name__ == "__main__":
    unittest.main()
