// Exemple de la consigne : concaténation en boucle et service web appelé en boucle.
using System.Net.Http;
public class Rapport {
  public async Task<string> Generer(List<Client> clients) {
    string csv = "";
    foreach (var c in clients) {
      csv += c.Nom + ";" + c.Solde + "\n";            // GS-GEN-001
      var http = new HttpClient();                      // GS-CS-001
      c.Solde = await http.GetStringAsync("/solde/" + c.Id); // GS-NET-001
      var actifs = clients.Where(x => x.Actif).ToList(); // GS-CS-002
    }
    return csv;
  }
}
